import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";
import { NotAMemberError } from "@/server/application/errors";
import type { RunOptions, UnitOfWork } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { mapAccountRefs } from "@/server/application/workbook/keys";
import type { OperationRow } from "@/server/application/workbook/model";
import { RULE_VERSION, computeBalances, d } from "@/server/domain";

/** Opening cash, a USDC salary, a purchase of USDC, a reversed expense and a corrected one: 8 operations. */
async function setup() {
  const base = await setupPostingWorld();
  const { post, commands, world, ledgerId } = base;
  await post(commands.opening({ effectiveAt: "2026-03-10T09:00:00.000Z", amount: { currency: "ARS", amount: "50000" } }));
  await post(commands.income({ effectiveAt: "2026-03-10T10:00:00.000Z", externalRef: "PAY-1", evidenceRef: "0xabc" }));
  await post(commands.conversion({ effectiveAt: "2026-03-10T11:00:00.000Z" }));
  const reversed = await post(commands.expenseUsdc("3"));
  const reversal = await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: reversed.operationId, idempotencyKey: "undo", reason: "never happened" });
  const wrong = await post(commands.expenseArs("250"));
  world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
  const corrected = await correctOperation(world.deps, { ledgerId, actor: OWNER, operationId: wrong.operationId, reason: "typo", replacement: commands.expenseArs("300") });
  const doExport = (actor = OWNER) => exportLedger(world.deps, { ledgerId, actor });
  return { ...base, reversed, reversal, wrong, corrected, doExport };
}

const commandOf = (row: OperationRow) => parsePostCommand({ ...row.payload, idempotencyKey: row.key });

describe("exportLedger", () => {
  it("describes the ledger, the export and the head of its audit chain", async () => {
    const { doExport, run } = await setup();
    const head = await run("read", (tx) => tx.audit.head());
    const { data, filename } = await doExport();
    expect(data.meta).toEqual({
      schemaVersion: 3,
      exportCode: expect.stringMatching(/^[0-9a-f-]{36}$/),
      functionalCurrency: "ARS",
      ruleVersion: RULE_VERSION,
      exportedAt: "2026-03-11T15:00:00.000Z",
      auditHead: { seq: head!.seq, hash: head!.hash },
    });
    expect(filename).toBe("ohmygold-test-ledger-2026-03-11.xlsx");
    expect((await doExport()).data.meta.exportCode).not.toBe(data.meta.exportCode);
    expect(data.currencies).toContainEqual({ at: { sheet: "Currencies", row: expect.any(Number) }, code: "USDC", kind: "CRYPTO", scale: 6 });
  });

  it("names the file safely whatever the ledger is called, dated by the caller's wall clock", async () => {
    const { doExport, run, world } = await setup();
    world.clock.set(new Date("2026-03-11T22:00:00.000Z"));
    await run("write", (tx) => tx.ledgers.update({ name: '../Años "2026"\r\n/ x' }));
    expect((await doExport()).filename).toBe("ohmygold-anos-2026-x-2026-03-11.xlsx");
    await run("write", (tx) => tx.ledgers.update({ name: "家計" }));
    expect((await doExport()).filename).toBe("ohmygold-ledger-2026-03-11.xlsx");
  });

  it("lists every account, income and expense ones included, parents before children, with system keys and status", async () => {
    const { doExport, run, ids } = await setup();
    const child = randomUUID();
    await run("write", async (tx) => {
      await tx.accounts.create({ id: child, kind: "EXPENSE", name: "Bakery", subtype: "FOOD", parentId: ids.food, openedAt: "2026-02-01" });
      await tx.accounts.update(ids.savings, { status: "CLOSED" });
    });
    const { data } = await doExport();
    expect(new Set(data.accounts.map((a) => a.kind))).toEqual(new Set(["ASSET", "EQUITY", "INCOME", "EXPENSE"]));
    expect(data.accounts.map((a) => a.key)).toEqual(data.accounts.map((_, i) => `CTA-${i + 1}`));
    // Only the ones the movements were filed under: no account is listed as a category.
    expect(data.categories.map((c) => c.name)).toEqual(["Any EXPENSE", "Any INCOME", "Any CONVERSION"]);
    expect(data.accounts.find((a) => a.name === "Saldos iniciales")).toMatchObject({ systemKey: "OPENING_BALANCES" });
    expect(data.accounts.find((a) => a.name === "Savings ARS")).toMatchObject({ status: "CLOSED", currency: "ARS", openedAt: "2026-01-01" });

    const food = data.accounts.findIndex((a) => a.name === "Food");
    const bakery = data.accounts.findIndex((a) => a.name === "Bakery");
    expect(data.accounts[bakery]).toMatchObject({ parent: data.accounts[food]!.key });
    expect(food).toBeLessThan(bakery);
    expect("systemKey" in data.accounts[food]!).toBe(false);
  });

  it("lists categories with their type and names each movement's", async () => {
    const { doExport, world, ledgerId, commands } = await setup();
    const category = async (type: CategoryType, name: string, icon: CategoryIconKey, colour: CategoryColourKey) =>
      (await createCategory(world.deps, { ledgerId, actor: OWNER, type, name, icon, colour })).id;
    const pay = await category("INCOME", "Sueldo", "salary", "emerald");
    const trips = await category("EXPENSE", "Viajes", "transport", "sky");
    const food = await category("EXPENSE", "Comida", "food", "orange");
    const record = (command: unknown, categoryId: string) => postOperation(world.deps, { ledgerId, actor: OWNER, command, categoryId });
    const at = { effectiveAt: "2026-03-11T12:00:00.000Z" };
    await record(commands.expenseArs("10", at), food);
    await record(commands.income(at), pay);
    const annulled = await record(commands.expenseArs("20", at), trips);
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: annulled.operationId, idempotencyKey: "undo-trip", reason: "cancelled" });
    await deleteCategory(world.deps, { ledgerId, actor: OWNER, categoryId: trips });

    const { data } = await doExport();
    const at2 = (row: number) => ({ sheet: "Categories", row });
    /** The ones the movements of `setup` were filed under. */
    const any = (row: number, type: CategoryType) => ({ at: at2(row), key: `CAT-${row - 1}`, type, name: `Any ${type}`, icon: "other", colour: "neutral", status: "ACTIVE" });
    expect(data.categories).toEqual([
      any(2, "EXPENSE"),
      { at: at2(3), key: "CAT-2", type: "EXPENSE", name: "Comida", icon: "food", colour: "orange", status: "ACTIVE" },
      { at: at2(4), key: "CAT-3", type: "EXPENSE", name: "Viajes", icon: "transport", colour: "sky", status: "DELETED" },
      any(5, "INCOME"),
      { at: at2(6), key: "CAT-5", type: "INCOME", name: "Sueldo", icon: "salary", colour: "emerald", status: "ACTIVE" },
      any(7, "CONVERSION"),
    ]);
    // The annulled movement keeps naming its category; the reversal row carries none.
    const ofSetup = [undefined, "CAT-4", "CAT-6", "CAT-1", undefined, "CAT-1", undefined, "CAT-1"];
    expect(data.operations.map((o) => o.category)).toEqual([...ofSetup, "CAT-2", "CAT-5", "CAT-3", undefined]);
    expect(data.operations.at(-1)).toMatchObject({ type: "REVERSAL", reverses: "OP-11" });
  });

  it("exports rates with the links between them", async () => {
    const { doExport, run } = await setup();
    await run("write", async (tx) => {
      const [first] = await tx.rates.all();
      await tx.rates.add({ id: randomUUID(), base: "USDC", quote: "ARS", rate: d("1201.5"), effectiveAt: first!.effectiveAt, source: "MANUAL", sourceType: "MANUAL", supersedesId: first!.id });
    });
    const { rates } = (await doExport()).data;
    const old = rates.find((r) => r.rate === "1200")!;
    expect(old).toMatchObject({ base: "USDC", quote: "ARS", effectiveAt: "2026-03-09T00:00:00.000Z", source: "MANUAL", sourceType: "MANUAL" });
    expect(rates.find((r) => r.rate === "1201.5")).toMatchObject({ supersedes: old.key });
  });

  it("exports reversals and corrections as pairs, in the order they were posted, never netted", async () => {
    const { doExport } = await setup();
    const { operations } = (await doExport()).data;
    expect(operations.map((o) => [o.key, o.type, o.reverses, o.supersedes])).toEqual([
      ["OP-1", "OPENING_BALANCE", undefined, undefined],
      ["OP-2", "INCOME", undefined, undefined],
      ["OP-3", "CONVERSION", undefined, undefined],
      ["OP-4", "EXPENSE", undefined, undefined],
      ["OP-5", "REVERSAL", "OP-4", undefined],
      ["OP-6", "EXPENSE", undefined, undefined],
      ["OP-7", "REVERSAL", "OP-6", undefined],
      ["OP-8", "EXPENSE", undefined, "OP-6"],
    ]);
    expect(operations.map((o) => o.at.row)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
    expect(operations[4]!.payload).toEqual({ type: "REVERSAL", reversesOperationId: "OP-4", reason: "never happened", effectiveAt: operations[4]!.effectiveAt });
    expect(operations[1]).toMatchObject({ externalRef: "PAY-1", evidenceRef: "0xabc", ruleVersion: 1, effectiveAt: "2026-03-10T10:00:00.000Z" });
  });

  it("keeps who first recorded each operation and when, also behind a correction", async () => {
    const { doExport } = await setup();
    const { operations } = (await doExport()).data;
    expect(operations[0]).toMatchObject({ originalRecordedAt: "2026-03-10T15:00:00.000Z", originalCreatedBy: "u1" });
    expect(operations[6]).toMatchObject({ originalRecordedAt: "2026-03-11T15:00:00.000Z" });
    expect(operations[7]).toMatchObject({ originalRecordedAt: "2026-03-10T15:00:00.000Z", originalCreatedBy: "u1" });
  });

  it("puts no database id anywhere: every reference is a key defined in the sheets", async () => {
    const { doExport } = await setup();
    const { data } = await doExport();
    const { exportCode, ...meta } = data.meta;
    expect(exportCode).toBeTruthy();
    expect(JSON.stringify({ ...data, meta })).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

    const accountKeys = new Set(data.accounts.map((a) => a.key));
    for (const row of data.operations.filter((o) => o.type !== "REVERSAL")) {
      mapAccountRefs(commandOf(row), (key) => {
        expect(accountKeys).toContain(key);
        return key;
      });
    }
    for (const row of data.journal) expect(accountKeys).toContain(row.accountKey);
  });

  it("makes the table rate an operation used explicit, saying where it came from", async () => {
    const { doExport } = await setup();
    const { operations } = (await doExport()).data;
    const explicit = [{ base: "USDC", quote: "ARS", rate: "1200", reason: "Tipo de cambio exportado de MANUAL, vigente desde 2026-03-09T00:00:00.000Z" }];
    expect(commandOf(operations[1]!).rateOverrides).toEqual(explicit);
    expect(commandOf(operations[3]!).rateOverrides).toEqual(explicit);
    expect("rateOverrides" in operations[0]!.payload).toBe(false);
    expect("rateOverrides" in operations[2]!.payload).toBe(false);
  });

  it("keeps an override the user gave, with its reason", async () => {
    const { doExport, post, commands } = await setup();
    const override = { base: "USDC", quote: "ARS", rate: "1300.25", reason: "agreed with employer" };
    await post(commands.income({ effectiveAt: "2026-03-11T12:00:00.000Z", rateOverrides: [override] }));
    expect((await doExport()).data.operations.at(-1)!.payload.rateOverrides).toEqual([override]);
  });

  it("makes a rate read from the inverse pair explicit in the direction the operation uses", async () => {
    const { doExport, run, post, commands } = await setup();
    const usd = randomUUID();
    await run("write", async (tx) => {
      await tx.accounts.create({ id: usd, kind: "ASSET", name: "Bank USD", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" });
      await tx.rates.add({ id: randomUUID(), base: "ARS", quote: "USD", rate: d("0.0008"), effectiveAt: new Date("2026-03-09T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" });
    });
    await post(commands.adjustment({ accountId: usd, amount: { currency: "USD", amount: "2" } }));
    expect((await doExport()).data.operations.at(-1)!.payload.rateOverrides).toMatchObject([{ base: "USD", quote: "ARS", rate: "1250" }]);
  });

  it("states the executed value of a conversion between two foreign currencies", async () => {
    const { doExport, run, post, commands, ids } = await setup();
    const usd = randomUUID();
    await run("write", (tx) => tx.accounts.create({ id: usd, kind: "ASSET", name: "Bank USD", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" }));
    await post(commands.conversion({ effectiveAt: "2026-03-11T12:00:00.000Z", fromAccountId: ids.bank, toAccountId: usd, from: { currency: "USDC", amount: "4" }, to: { currency: "USD", amount: "3.99" } }));
    const { payload } = (await doExport()).data.operations.at(-1)!;
    expect(payload.executedFunctional).toEqual({ currency: "ARS", amount: "4800" });
    expect("rateOverrides" in payload).toBe(false);
  });

  it("totals the journal per account and currency, equal to the computed balances", async () => {
    const { doExport, run } = await setup();
    const { data } = await doExport();
    const balances = await run("read", async (tx) => {
      const names = new Map((await tx.accounts.info()).map((a) => [a.id, a.name]));
      return new Map([...computeBalances(await tx.entries.all())].map(([id, b]) => [names.get(id)!, b]));
    });
    const nameOf = new Map(data.accounts.map((a) => [a.key, a.name]));
    const totals = new Map<string, { native: string; functional: string }>();
    for (const row of data.journal) {
      const name = nameOf.get(row.accountKey)!;
      const sum = totals.get(name) ?? { native: "0", functional: "0" };
      totals.set(name, { native: d(sum.native).plus(d(row.native)).toFixed(), functional: d(sum.functional).plus(d(row.functional)).toFixed() });
    }
    expect(Object.fromEntries(totals)).toEqual(Object.fromEntries([...balances].map(([name, b]) => [name, { native: b.native.toFixed(), functional: b.functional.toFixed() }])));

    const food = data.accounts.find((a) => a.name === "Food")!.key;
    expect(data.journal.filter((r) => r.accountKey === food).map(({ currency, native, functional }) => ({ currency, native, functional }))).toEqual([
      { currency: "ARS", native: "300", functional: "300" },
      { currency: "USDC", native: "0", functional: "0" },
    ]);
  });

  it("says in which order FIFO sees the lots of each operation, which their ids decide when acquired at one instant", async () => {
    const { doExport, post, commands, ids, run } = await setup();
    const wallet = randomUUID();
    const at = "2026-03-11T12:00:00.000Z";
    await run("write", (tx) => tx.accounts.create({ id: wallet, kind: "ASSET", name: "Wallet", subtype: "WALLET", currency: "USDC", openedAt: "2026-01-01" }));
    for (const amount of ["1", "2", "4"]) await post(commands.income({ effectiveAt: at, incomeLines: [{ accountId: ids.salary, amount: { currency: "USDC", amount } }] }));
    await post(commands.transfer({ effectiveAt: at, fromAccountId: ids.bank, toAccountId: wallet, amount: { currency: "USDC", amount: "27" } }));
    const { operations } = (await doExport()).data;
    const lots = await run("read", (tx) => tx.lots.all());
    const rankOf = (id: string) => lots.map((l) => l.id).sort((a, b) => a.localeCompare(b)).indexOf(id) + 1;
    const operationsWithLots = operations.filter((o) => o.lotOrder);
    expect(operationsWithLots.map((o) => o.lotOrder!.length)).toEqual([1, 1, 1, 1, 1, 5]);
    expect(operationsWithLots.flatMap((o) => o.lotOrder!).sort((a, b) => a - b)).toEqual(lots.map((_, i) => i + 1));

    // The transfer lists its lots in the order it drew the ones they came from.
    const drawn = lots.filter((l) => l.accountId === ids.bank && !l.voided).sort((a, b) => a.acquiredAt.getTime() - b.acquiredAt.getTime() || a.id.localeCompare(b.id));
    const moved = operations.at(-1)!.lotOrder!.map((rank) => lots.find((l) => rankOf(l.id) === rank)!);
    expect(moved.map((l) => l.qtyInitial.toFixed())).toEqual(drawn.map((l) => l.qtyInitial.toFixed()));
  });

  it("summarises each operation for people", async () => {
    const { doExport } = await setup();
    expect((await doExport()).data.operations[5]!.summary).toBe("Food 250 ARS; Cash ARS -250 ARS");
  });

  it("exports a ledger with no operations", async () => {
    const { world, ledgerId } = await setupPostingWorld();
    const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
    expect(data).toMatchObject({ operations: [], journal: [] });
    expect("auditHead" in data.meta).toBe(false);
  });

  it("rejects a non-member", async () => {
    const { doExport } = await setup();
    await expect(doExport({ userId: "stranger" })).rejects.toBeInstanceOf(NotAMemberError);
  });

  it("exports an archived ledger", async () => {
    const { doExport, world, ledgerId } = await setup();
    await archiveLedger(world.deps, { ledgerId, actor: OWNER });
    expect((await doExport()).data.operations).toHaveLength(8);
  });

  it("reads one consistent snapshot", async () => {
    const { world, ledgerId } = await setup();
    const seen: unknown[] = [];
    const uow: UnitOfWork = {
      ...world.unitOfWork,
      run: (scope, fn, opts?: RunOptions) => {
        seen.push([scope.mode, opts]);
        return world.unitOfWork.run(scope, fn, opts);
      },
    };
    await exportLedger({ ...world.deps, uow }, { ledgerId, actor: OWNER });
    expect(seen).toEqual([["read", { isolation: "REPEATABLE_READ_READ_ONLY" }]]);
  });
});
