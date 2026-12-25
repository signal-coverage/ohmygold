import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CategoryType } from "@/server/application/categories/consts";
import type { LedgerTx } from "@/server/application/ports";
import { assignCategory } from "@/server/application/use-cases/assign-category";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createAccount } from "@/server/application/use-cases/create-account";
import { createCategory } from "@/server/application/use-cases/create-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { getCashFlow } from "@/server/application/use-cases/get-cash-flow";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { previewImport } from "@/server/application/use-cases/preview-import";
import { importAndReplace } from "@/server/application/use-cases/replace-ledger";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { WorkbookError } from "@/server/application/workbook/errors";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { computeBalances } from "@/server/domain";
import { readWorkbook } from "@/server/infrastructure/excel/reader";
import { editZip } from "@/server/infrastructure/excel/testing/zip";
import { writeWorkbook } from "@/server/infrastructure/excel/writer";
import { OWNER, bootstrapLedger, openResultAccount, realDeps } from "@/server/infrastructure/prisma/testing/world";

const database = migratedDatabase();

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

/**
 * Several incomes at one instant, a conversion each way, a reversal, corrections, a nested account, a closed one, and
 * movements under categories, one of them deleted since its only movement was reversed.
 */
async function richLedger() {
  const { deps, clock } = realDeps(db);
  const base = await bootstrapLedger(deps);
  const { ledgerId, actor, ids, commands, post } = base;
  const at = (time: string) => ({ effectiveAt: `2026-03-10T${time}:00.000Z` });
  const usdc = (amount: string) => ({ currency: "USDC", amount });

  const bakery = await openResultAccount(deps, ledgerId, actor, { kind: "EXPENSE", name: "A bakery", subtype: "FOOD", parentId: ids.food });
  const { accountId: spare } = await createAccount(deps, { ledgerId, actor, kind: "ASSET", name: "Spare", subtype: "CASH", currency: "ARS", openedAt: "2026-01-01" });
  const { accountId: usd } = await createAccount(deps, { ledgerId, actor, kind: "ASSET", name: "Bank USD", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" });
  await closeAccount(deps, { ledgerId, actor, accountId: spare });

  const category = async (type: CategoryType, name: string) => (await createCategory(deps, { ledgerId, actor, type, name, icon: "other", colour: "neutral" })).id;
  const [food, pay, saving, exchange, abandoned] = [await category("EXPENSE", "Comida"), await category("INCOME", "Sueldo"), await category("TRANSFER", "Ahorro"), await category("CONVERSION", "Cambios"), await category("CONVERSION", "Ventas")];
  const file = (operation: { operationId: string }, categoryId: string) => assignCategory(deps, { ledgerId, actor, operationId: operation.operationId, categoryId });

  await file(await post(commands.income("1000", { ...at("10:00"), description: '=HYPERLINK("http://evil.example","pay")', externalRef: "-7" })), pay);
  for (const amount of ["1.5", "2.5", "3.123456", "4", "5"]) await post(commands.income(amount, { ...at("10:30"), assetAccountId: ids.wallet }));
  const sale = await post(commands.sellUsdc("400", "492000.00", at("11:00")));
  await post(commands.expense("7.75", { ...at("11:30"), assetAccountId: ids.wallet, lines: [{ accountId: bakery, amount: usdc("7.75") }] }));
  await file(await post(commands.transfer("100", at("12:00"))), saving);
  await file(await post(commands.sellUsdc("50", "0", { ...at("12:30"), toAccountId: usd, to: { currency: "USD", amount: "49.9" } })), exchange);
  const lunch = await post(commands.expense("5", at("13:00")));
  await file(lunch, food);
  await file(sale, abandoned);
  await reverseOperation(deps, { ledgerId, actor, operationId: sale.operationId, idempotencyKey: "undo-sale", reason: "sold at the wrong price" });
  await deleteCategory(deps, { ledgerId, actor, categoryId: abandoned });
  clock.set(new Date("2026-03-11T15:00:00.000Z"));
  const fixed = await correctOperation(deps, { ledgerId, actor, operationId: lunch.operationId, reason: "it was 6", replacement: commands.expense("6", { effectiveAt: "2026-03-11T14:00:00.000Z" }) });
  clock.set(new Date("2026-03-12T15:00:00.000Z"));
  await correctOperation(deps, { ledgerId, actor, operationId: fixed.operationId, reason: "it was 6.5", replacement: commands.expense("6.5", { effectiveAt: "2026-03-12T14:00:00.000Z" }) });
  return { ...base, deps, clock };
}

const fileOf = async (deps: ReturnType<typeof realDeps>["deps"], ledgerId: string) => {
  const { data, filename } = await exportLedger(deps, { ledgerId, actor: OWNER });
  const bytes = await writeWorkbook(data);
  return { data, filename, bytes, fileHash: createHash("sha256").update(bytes).digest("hex") };
};

/** The books of a ledger with names and sequence numbers instead of ids, so two ledgers can be compared. */
const booksOf = (tx: LedgerTx) =>
  (async () => {
    const [info, operations, entries] = [await tx.accounts.info(), await tx.operations.all(), await tx.entries.all()];
    const names = new Map(info.map((a) => [a.id, a.name]));
    const seqs = new Map(entries.map((e) => [e.operationId, e.seq]));
    const [categories, labels] = [await tx.categories.all(), await tx.categories.labels()];
    const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
    return {
      categories: categories.map((c) => [c.name, c.type, c.icon, c.colour, c.status]).sort(),
      labels: entries.map((e) => [e.seq, categoryNames.get(labels.get(e.operationId) ?? "")] as const).sort((a, b) => a[0] - b[0]),
      accounts: info.map((a) => [a.name, a.kind, a.subtype, a.currency, a.status, a.openedAt, a.systemKey, a.parentId && names.get(a.parentId)]),
      balances: Object.fromEntries([...computeBalances(entries)].map(([id, b]) => [names.get(id), [b.native.toFixed(), b.functional.toFixed()]])),
      operations: operations
        .map((o) => [seqs.get(o.id), o.type, o.effectiveAt, o.effectiveDate, o.description, o.externalRef, o.reversesOperationId && seqs.get(o.reversesOperationId), o.supersedesOperationId && seqs.get(o.supersedesOperationId)])
        .sort((a, b) => Number(a[0]) - Number(b[0])),
    };
  })();

describe("export, write, read and import on the real database", () => {
  it("copies the books exactly, under new ids, and the copy checks clean", async () => {
    const { deps, ledgerId: source, clock } = await richLedger();
    const { data, filename, bytes, fileHash } = await fileOf(deps, source);
    const read = await readWorkbook(bytes, filename);
    expect(read).toEqual(data);

    clock.set(new Date("2026-03-13T15:00:00.000Z"));
    const copy = randomUUID();
    expect(await previewImport(deps, { actor: OWNER, data: read, fileHash, name: "Copy" })).toMatchObject({ ok: true, issues: [] });
    expect(await importWorkbook(deps, { actor: OWNER, data: read, fileHash, name: "Copy", ledgerId: copy, mode: "new" })).toEqual({ ledgerId: copy, replayed: false });

    const books = (ledgerId: string) => deps.uow.run({ ledgerId, actor: OWNER, mode: "read" }, booksOf);
    const original = await books(source);
    expect(original.operations.filter((o) => o[1] === "REVERSAL")).toHaveLength(3);
    expect(original.operations.filter((o) => o[7] !== undefined)).toHaveLength(2);
    expect(original.categories).toContainEqual(["Ventas", "CONVERSION", "other", "neutral", "DELETED"]);
    // Both corrections and every reversal keep their movement's category.
    expect(original.labels.filter(([, name]) => name === "Comida")).toHaveLength(5);
    expect(original.labels.filter(([, name]) => name === "Ventas")).toHaveLength(2);
    expect(await books(copy)).toEqual(original);
    expect(await runIntegrityCheck(deps, { ledgerId: copy, actor: OWNER })).toMatchObject({ findings: [], checkedEntries: data.operations.length });

    for (const [from, to] of [["2026-03-01", "2026-03-31"], ["2026-03-11", "2026-03-11"]] as const) {
      const flow = await getCashFlow(deps, { ledgerId: source, actor: OWNER, from, to });
      expect(await getCashFlow(deps, { ledgerId: copy, actor: OWNER, from, to })).toEqual(flow);
    }
  });

  it("copies a conversion of 125000 ARS into 100 USD with the same balances, in a file with no rates", async () => {
    const { deps } = realDeps(db);
    const { ledgerId: source, actor, ids, post } = await bootstrapLedger(deps);
    const { accountId: usd } = await createAccount(deps, { ledgerId: source, actor, kind: "ASSET", name: "Bank USD", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" });
    const effectiveAt = "2026-03-10T12:00:00.000Z";
    await post({ type: "OPENING_BALANCE", idempotencyKey: "open", effectiveAt, description: "cash", accountId: ids.cash, amount: { currency: "ARS", amount: "200000" } });
    await post({ type: "CONVERSION", idempotencyKey: "buy", effectiveAt, description: "buy dollars", fromAccountId: ids.cash, toAccountId: usd, from: { currency: "ARS", amount: "125000" }, to: { currency: "USD", amount: "100" } });

    const { filename, bytes, fileHash } = await fileOf(deps, source);
    const read = await readWorkbook(bytes, filename);
    expect(read).not.toHaveProperty("rates");
    expect(read.meta).not.toHaveProperty("functionalCurrency");
    expect(read.journal.map((row) => Object.keys(row).sort())).toEqual(read.journal.map(() => ["accountKey", "at", "currency", "native"]));
    const copy = randomUUID();
    await importWorkbook(deps, { actor: OWNER, data: read, fileHash, name: "Copy", ledgerId: copy, mode: "new" });

    const balances = (ledgerId: string) => deps.uow.run({ ledgerId, actor: OWNER, mode: "read" }, async (tx) => (await booksOf(tx)).balances);
    const original = await balances(source);
    expect(original).toMatchObject({ "Cash ARS": ["75000", expect.any(String)], "Bank USD": ["100", expect.any(String)] });
    expect(await balances(copy)).toEqual(original);
  });

  it("refuses the file when one money cell changes, and stores nothing", async () => {
    const { deps, ledgerId: source } = await richLedger();
    const { data, filename, bytes, fileHash } = await fileOf(deps, source);
    const wallet = data.accounts.find((a) => a.name === "Wallet USDC")!;
    const { native, at } = data.journal.find((j) => j.accountKey === wallet.key)!;
    const changed = native.replace(/\d$/, (digit) => String((Number(digit) + 1) % 10));
    const tampered = editZip(bytes, (parts) => {
      const [name, xml] = [...parts].find(([, text]) => text.includes(`>${native}</t>`))!;
      parts.set(name, xml.replace(`>${native}</t>`, `>${changed}</t>`));
    });

    const count = async () => (await database.query("SELECT count(*)::int AS n FROM ledger")).rows[0].n as number;
    const before = await count();
    const error = await importWorkbook(deps, { actor: OWNER, data: await readWorkbook(tampered, filename), fileHash, name: "Copy", ledgerId: randomUUID(), mode: "new" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkbookError);
    expect((error as WorkbookError).issues).toMatchObject([{ sheet: "Control", row: at.row, column: "Saldo", message: expect.stringContaining("Wallet USDC") as string }]);
    expect(await count()).toBe(before);
  });

  it("replaces a ledger with its own copy: the old one is archived and still readable", async () => {
    const { deps, ledgerId: source } = await richLedger();
    const { filename, bytes, fileHash } = await fileOf(deps, source);
    const data = await readWorkbook(bytes, filename);
    const { target } = await previewImport(deps, { actor: OWNER, data, fileHash, name: "Copy", replaceLedgerId: source });
    const ledgerId = randomUUID();
    const input = { actor: OWNER, data, fileHash, name: "Copy", ledgerId, replace: { ledgerId: source, expectedLastSeq: target!.lastSeq }, confirm: true };
    const done = { ledgerId, archivedLedgerId: source, replaced: true };
    expect(await importAndReplace(deps, input)).toEqual(done);
    expect(await importAndReplace(deps, input)).toEqual(done);
    const statuses = new Map((await deps.uow.listLedgers(OWNER)).map((l) => [l.id, l.status]));
    expect([statuses.get(source), statuses.get(ledgerId)]).toEqual(["ARCHIVED", "ACTIVE"]);
    expect((await runIntegrityCheck(deps, { ledgerId: source, actor: OWNER })).findings).toEqual([]);
  });
});
