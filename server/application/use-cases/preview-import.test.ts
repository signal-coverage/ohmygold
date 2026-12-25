import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ForbiddenError, NotAMemberError, ValidationError } from "@/server/application/errors";
import type { UnitOfWork } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { FILE_HASH, setupRichLedger } from "@/server/application/testing/rich-ledger";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { previewImport } from "@/server/application/use-cases/preview-import";
import { LedgerArchivedError } from "@/server/domain";

async function setup() {
  const rich = await setupRichLedger();
  const { world, data } = rich;
  const preview = (over: Partial<Parameters<typeof previewImport>[1]> = {}) => previewImport(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ...over });
  const doImport = () => importWorkbook(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId: randomUUID(), mode: "new" });
  return { ...rich, preview, doImport };
}

/** Efectivo opens with 1000 ARS and spends 1500; a card opens owing 20000. */
async function setupShort() {
  const base = await setupPostingWorld();
  const { post, commands, world, ledgerId, run } = base;
  const [efectivo, card] = [randomUUID(), randomUUID()];
  await run("write", async (tx) => {
    await tx.accounts.create({ id: efectivo, kind: "ASSET", name: "Efectivo", subtype: "CASH", currency: "ARS", openedAt: "2026-01-01" });
    await tx.accounts.create({ id: card, kind: "LIABILITY", name: "Card", subtype: "CREDIT_CARD", currency: "ARS", openedAt: "2026-01-01" });
  });
  await post(commands.opening({ accountId: efectivo, amount: { currency: "ARS", amount: "1000" } }));
  await post(commands.expenseArs("1500", { assetAccountId: efectivo }));
  await post(commands.opening({ accountId: card, amount: { currency: "ARS", amount: "20000" } }));

  const preview = async () => {
    const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
    const result = await previewImport(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy" });
    return { data, result, keyOf: (name: string) => data.accounts.find((a) => a.name === name)!.key };
  };
  return { ...base, preview };
}

describe("previewImport", () => {
  it("says what the import would create and persists nothing", async () => {
    const { data, preview, world, stats } = await setup();
    const [ledgers, before] = [[...world.state.ledgers.keys()], await stats()];
    const result = await preview();
    expect(result).toEqual({
      ok: true,
      issues: [],
      summary: { accounts: data.accounts.length + data.categories.length, operations: data.operations.length - 2, reversals: 2, entries: data.operations.length },
      balances: expect.any(Array),
      belowZero: [],
      warnings: [],
    });
    const plain = (rows: readonly { accountKey: string; currency: string; native: string }[]) =>
      rows.map(({ accountKey, currency, native }) => ({ accountKey, currency, native })).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    expect(plain(result.balances)).toEqual(plain(data.journal));
    // Each balance is told in its own currency only.
    expect(result.balances.map((b) => Object.keys(b).sort())).toEqual(result.balances.map(() => ["accountKey", "currency", "native"]));
    expect([...world.state.ledgers.keys()]).toEqual(ledgers);
    expect(await stats()).toEqual(before);
  });

  it("returns the problems of a bad file instead of throwing", async () => {
    const { data, preview, world } = await setup();
    const ledgers = [...world.state.ledgers.keys()];
    const unknown = structuredClone(data);
    unknown.operations[0]!.payload.accountId = "ACC-99";
    expect(await preview({ data: unknown })).toMatchObject({ ok: false, issues: [{ sheet: "Operaciones", row: 2, column: "Datos" }], balances: [], summary: { operations: data.operations.length - 2, entries: 0 } });

    const tampered = structuredClone(data);
    tampered.journal[0]!.native = "1";
    expect(await preview({ data: tampered })).toMatchObject({ ok: false, issues: [{ sheet: "Control", row: 2 }] });
    expect([...world.state.ledgers.keys()]).toEqual(ledgers);
  });

  it("names a system account the file has no row for as the Sistema column would", async () => {
    const { data, preview } = await setup();
    const file = structuredClone(data);
    const dropped = new Set(file.accounts.filter((a) => a.systemKey?.startsWith("FX_CLEARING:")).map((a) => a.key));
    file.accounts = file.accounts.filter((a) => !dropped.has(a.key));
    file.journal = file.journal.filter((row) => !dropped.has(row.accountKey));
    const { balances, issues } = await preview({ data: file });
    expect(balances.map((b) => b.accountKey)).toContain("Cambio de moneda ARS");
    expect(issues.map((i) => i.message).join("\n")).toMatch(/no está en el archivo: Sistema Cambio de moneda ARS\)/);
    expect(JSON.stringify({ balances, issues })).not.toContain("FX_CLEARING");
  });

  it("lets an unexpected failure through, as the import would", async () => {
    const { data, world } = await setup();
    const uow: UnitOfWork = {
      ...world.unitOfWork,
      run: (scope, fn, opts) => world.unitOfWork.run(scope, (tx) => fn({ ...tx, entries: { ...tx.entries, insert: () => Promise.reject(new Error("disk full")) } }), opts),
    };
    await expect(previewImport({ ...world.deps, uow }, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy" })).rejects.toThrow("disk full");
  });

  it("warns when the actor already imported the file, and only that actor", async () => {
    const { preview, doImport, world } = await setup();
    await doImport();
    const importedAt = world.clock.now().toISOString();
    world.clock.set(new Date("2026-03-21T15:00:00.000Z"));
    expect(await preview()).toMatchObject({ ok: true, warnings: [{ code: "ALREADY_IMPORTED", importedAt }] });
    expect((await preview({ actor: { userId: "stranger" } })).warnings).toEqual([]);
    expect((await preview({ fileHash: "cd".repeat(32) })).warnings).toEqual([]);
  });

  it("lists the money accounts the file leaves below zero, and the import still goes through", async () => {
    const { preview, world } = await setupShort();
    const { data, result, keyOf } = await preview();
    expect(result).toMatchObject({ ok: true, issues: [] });
    // Neither the card, which is a debt, nor the system accounts, whose balances are negative by nature.
    expect(result.belowZero).toEqual([{ accountKey: keyOf("Efectivo"), accountName: "Efectivo", currency: "ARS", balance: "-500" }]);
    await expect(importWorkbook(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId: randomUUID(), mode: "new" })).resolves.toMatchObject({ replayed: false });
  });

  it("judges those balances as of now, leaving movements dated later for their day", async () => {
    const { preview, post, commands, ids, world } = await setupShort();
    await post(commands.expenseArs("40", { assetAccountId: ids.savings, effectiveAt: "2026-03-15T12:00:00.000Z" }));
    const listed = async () => (await preview()).result.belowZero.map((a) => [a.accountName, a.balance]);
    expect(await listed()).toEqual([["Efectivo", "-500"]]);
    world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
    expect(await listed()).toEqual([["Efectivo", "-500"], ["Savings ARS", "-40"]]);
  });

  describe("to replace a ledger", () => {
    it("returns the state of the ledger it would archive", async () => {
      const { preview, ledgerId, data } = await setup();
      expect(await preview({ replaceLedgerId: ledgerId })).toMatchObject({ ok: true, target: { ledgerId, lastSeq: String(data.operations.length) } });
    });

    it("needs an owner of a ledger that is not archived yet", async () => {
      const { preview, ledgerId, run, world } = await setup();
      await run("write", (tx) => tx.members.add("editor", "EDITOR"));
      await expect(preview({ replaceLedgerId: ledgerId, actor: { userId: "editor" } })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(preview({ replaceLedgerId: ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
      await expect(preview({ replaceLedgerId: randomUUID() })).rejects.toBeInstanceOf(NotAMemberError);
      await archiveLedger(world.deps, { ledgerId, actor: OWNER });
      await expect(preview({ replaceLedgerId: ledgerId })).rejects.toBeInstanceOf(LedgerArchivedError);
    });
  });

  it("validates its input", async () => {
    const { preview } = await setup();
    await expect(preview({ name: " " })).rejects.toBeInstanceOf(ValidationError);
    await expect(preview({ fileHash: "x" })).rejects.toBeInstanceOf(ValidationError);
    await expect(preview({ replaceLedgerId: "x" })).rejects.toBeInstanceOf(ValidationError);
  });
});
