import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { IdempotencyConflictError, NotAMemberError, ValidationError } from "@/server/application/errors";
import type { LedgerTx, UnitOfWork } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { FILE_HASH, setupRichLedger } from "@/server/application/testing/rich-ledger";
import { setupWalletWorld } from "@/server/application/testing/wallet-world";
import { inCodeNames } from "@/server/application/testing/workbook";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { listCategories } from "@/server/application/use-cases/list-categories";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { MAX_ISSUES } from "@/server/application/workbook/issues";
import type { AccountRow, CategoryRow, OperationRow, WorkbookData } from "@/server/application/workbook/model";

async function setup() {
  const rich = await setupRichLedger();
  const { world } = rich;
  const doImport = (over: Partial<Parameters<typeof importWorkbook>[1]> = {}) =>
    importWorkbook(world.deps, { actor: OWNER, data: rich.data, fileHash: FILE_HASH, name: "Copy", ledgerId: randomUUID(), mode: "new", ...over });
  const inCopy = <T>(ledgerId: string, fn: (tx: LedgerTx) => Promise<T>) => world.unitOfWork.run({ ledgerId, actor: OWNER, mode: "read" }, fn);
  return { ...rich, doImport, inCopy };
}

const row = (rows: readonly OperationRow[], type: string, nth = 0): OperationRow => rows.filter((o) => o.type === type)[nth]!;
const named = <R extends AccountRow | CategoryRow>(rows: readonly R[], name: string): R => rows.find((a) => a.name === name)!;

/** Everything the copy must have in common with its source: all but the export's own identity and clock. */
const comparable = ({ meta, ...rest }: WorkbookData) => ({ ...rest, functionalCurrency: meta.functionalCurrency, ruleVersion: meta.ruleVersion });

describe("importWorkbook", () => {
  it("rebuilds the same books under new ids: exporting the copy gives the same workbook", async () => {
    const { data, doImport, world, ledgerId: source, inCopy } = await setup();
    const { ledgerId, replayed } = await doImport();
    expect(replayed).toBe(false);
    expect(comparable((await exportLedger(world.deps, { ledgerId, actor: OWNER })).data)).toEqual(comparable(data));

    const idsOf = async (id: string) => inCopy(id, async (tx) => [...(await tx.accounts.all()), ...(await tx.operations.all()), ...(await tx.entries.all()), ...(await tx.lots.all()), ...(await tx.rates.all())].map((r) => r.id));
    const original = new Set(await idsOf(source));
    expect((await idsOf(ledgerId)).filter((id) => original.has(id))).toEqual([]);
  });

  it("restores categories, their status and each movement's label", async () => {
    const { doImport, inCopy, world, ledgerId: source } = await setup();
    const { ledgerId } = await doImport();

    const inUse = async (id: string) => (await listCategories(world.deps, { ledgerId: id, actor: OWNER })).map(({ type, name, icon, colour, movements }) => ({ type, name, icon, colour, movements }));
    expect(await inUse(ledgerId)).toEqual(await inUse(source));

    const stored = (id: string) =>
      inCopy(id, async (tx) => {
        const categories = await tx.categories.all();
        const names = new Map(categories.map((c) => [c.id, c.name]));
        const labels = await tx.categories.labels();
        return {
          status: Object.fromEntries(categories.map((c) => [c.name, c.status])),
          // In the order the books were written, reversals included.
          labels: (await tx.entries.all()).map((e) => names.get(labels.get(e.operationId) ?? "") ?? null),
        };
      });
    const original = await stored(source);
    expect(original.status).toEqual({ Comida: "ACTIVE", Viajes: "DELETED", Sueldo: "ACTIVE", Ahorro: "ACTIVE", Cambios: "ACTIVE" });
    // The reversed expense and its reversal both name the deleted category.
    expect(original.labels.filter((name) => name === "Viajes")).toHaveLength(2);
    expect(await stored(ledgerId)).toEqual(original);
  });

  it("imports movements recorded from the home with no note, and keeps them without one", async () => {
    const { world, ledgerId, record, id, category } = await setupWalletWorld();
    const shared = { accountId: id("Banco"), amount: "10", at: "2026-03-05T12:00:00.000Z", note: "" };
    await record({ ...shared, kind: "EXPENSE", categoryId: category("Comida") });
    await record({ ...shared, kind: "MOVE", toAccountId: id("Efectivo"), categoryId: category("Transferencias") });
    const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });

    const copy = await importWorkbook(world.deps, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId: randomUUID(), mode: "new" });

    const exported = (await exportLedger(world.deps, { ledgerId: copy.ledgerId, actor: OWNER })).data;
    expect(exported.operations.map((o) => o.description)).toEqual(["", ""]);
  });

  it("keeps the lots: same quantities and costs left, account by account", async () => {
    const { doImport, inCopy, ledgerId: source } = await setup();
    const { ledgerId } = await doImport();
    const lotsOf = (id: string) =>
      inCopy(id, async (tx) => {
        const names = new Map((await tx.accounts.info()).map((a) => [a.id, a.name]));
        return (await tx.lots.all()).map((l) => [names.get(l.accountId), l.acquiredAt, l.heldSince, l.qtyInitial.toFixed(), l.qtyRemaining.toFixed(), l.costRemainingFunctional.toFixed(), l.voided]);
      });
    expect(await lotsOf(ledgerId)).toEqual(await lotsOf(source));
  });

  it("creates an active ledger of the importer that passes the integrity check and remembers its export", async () => {
    const { data, doImport, inCopy, world } = await setup();
    const { ledgerId } = await doImport({ name: "  My copy " });
    expect(await runIntegrityCheck(world.deps, { ledgerId, actor: OWNER })).toMatchObject({ findings: [], checkedEntries: data.operations.length });
    const { ledger, members, records } = await inCopy(ledgerId, async (tx) => ({ ledger: await tx.ledgers.get(), members: await tx.members.list(), records: await tx.imports.byFileHash(FILE_HASH) }));
    expect(ledger).toMatchObject({ name: "My copy", status: "ACTIVE", sourceExportCode: data.meta.exportCode, lastSeq: data.operations.length });
    expect(members).toMatchObject([{ userId: "u1", role: "OWNER" }]);
    expect(records).toMatchObject([{ exportCode: data.meta.exportCode, fileHash: FILE_HASH, importedAt: world.clock.now(), resultingLedgerId: ledgerId, createdBy: "u1" }]);
  });

  it("leaves one audit row with the file's hash and counts, not its cells", async () => {
    const { data, doImport, inCopy } = await setup();
    const { ledgerId } = await doImport();
    const audit = await inCopy(ledgerId, (tx) => tx.audit.all());
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: "u1",
      action: "LEDGER_IMPORTED",
      entityType: "ledger",
      entityId: ledgerId,
      after: {
        name: "Copy",
        fileHash: FILE_HASH,
        exportCode: data.meta.exportCode,
        accounts: data.accounts.length + data.categories.length,
        rates: 2,
        reversals: 2,
        operations: data.operations.length - 2,
        entries: data.operations.length,
      },
    });
    expect(JSON.stringify(audit[0])).not.toContain("never happened");
  });

  it("imports a file without the columns only an export writes", async () => {
    const { data, doImport } = await setup();
    // The opening balance, 100 ARS moved to the savings account by way of the closed one, and two salaries.
    const operations = data.operations.slice(0, 5).map((o): OperationRow => {
      const bare = { ...o };
      delete bare.lotOrder;
      delete bare.originalRecordedAt;
      delete bare.originalCreatedBy;
      delete bare.summary;
      return bare;
    });
    const total = (name: string, currency: string, native: string, functional: string) => ({
      at: { sheet: "Journal" as const, row: 2 },
      accountKey: named(data.accounts, name).key,
      currency,
      native,
      functional,
    });
    const journal = [
      total("Saldos iniciales", "ARS", "-50000", "-50000"),
      total("Cash ARS", "ARS", "49900", "49900"),
      total("Savings ARS", "ARS", "100", "100"),
      total("Bank USDC", "USDC", "11", "13015"),
      total("Salary", "USDC", "-11", "-13015"),
    ];
    await expect(doImport({ data: { ...data, operations, journal } })).resolves.toMatchObject({ replayed: false });
  });

  describe("sent twice", () => {
    it("replays the same file into the same ledger id and writes nothing", async () => {
      const { doImport, inCopy } = await setup();
      const { ledgerId } = await doImport();
      expect(await doImport({ ledgerId, name: "Another name" })).toEqual({ ledgerId, replayed: true });
      const after = await inCopy(ledgerId, async (tx) => ({ audit: (await tx.audit.all()).length, records: (await tx.imports.byFileHash(FILE_HASH)).length, name: (await tx.ledgers.get())!.name }));
      expect(after).toEqual({ audit: 1, records: 1, name: "Copy" });
    });

    it("refuses another file, or a ledger that was not imported, under a used id", async () => {
      const { doImport, ledgerId: source } = await setup();
      const { ledgerId } = await doImport();
      await expect(doImport({ ledgerId, fileHash: "cd".repeat(32) })).rejects.toBeInstanceOf(IdempotencyConflictError);
      await expect(doImport({ ledgerId: source })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("tells a stranger nothing about a used id", async () => {
      const { doImport } = await setup();
      const { ledgerId } = await doImport();
      await expect(doImport({ ledgerId, actor: { userId: "stranger" } })).rejects.toBeInstanceOf(NotAMemberError);
    });
  });

  it.each([
    ["ledgerId", { ledgerId: "copy" }],
    ["name", { name: "  " }],
    ["name", { name: "x".repeat(121) }],
    ["fileHash", { fileHash: "ABC" }],
  ])("validates %s", async (field, over) => {
    const { doImport } = await setup();
    const error = await doImport(over).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toContain(field);
  });

  it("lets an unexpected failure through and persists nothing", async () => {
    const { doImport, world } = await setup();
    const before = [...world.state.ledgers.keys()];
    const uow: UnitOfWork = {
      ...world.unitOfWork,
      run: (scope, fn, opts) => world.unitOfWork.run(scope, (tx) => fn({ ...tx, audit: { ...tx.audit, append: () => Promise.reject(new Error("disk full")) } }), opts),
    };
    const { data } = await setupRichLedger();
    await expect(importWorkbook({ ...world.deps, uow }, { actor: OWNER, data, fileHash: FILE_HASH, name: "Copy", ledgerId: randomUUID(), mode: "new" })).rejects.toThrow("disk full");
    expect([...world.state.ledgers.keys()]).toEqual(before);
    await expect(doImport()).resolves.toMatchObject({ replayed: false });
  });
});

type Case = [title: string, change: (data: WorkbookData) => WorkbookIssue["sheet"] | Partial<WorkbookIssue>, message: RegExp];

/** Each case damages the exported file and returns where the import must point at. */
const REJECTED: Case[] = [
  ["a newer rule version", (f) => { f.meta.ruleVersion = 2; return "Meta"; }, /versión 2 de las reglas/i],
  ["an operation of another rule version", (f) => { f.operations[1]!.ruleVersion = 9; return { ...f.operations[1]!.at, column: "RuleVersion" }; }, /versión 9/],
  ["a functional currency outside the catalog", (f) => { f.meta.functionalCurrency = "XXX"; return "Meta"; }, /XXX/],
  ["a currency outside the catalog", (f) => { f.currencies.push({ at: { sheet: "Currencies", row: 90 }, code: "GOLD", kind: "CRYPTO", scale: 4 }); return { sheet: "Currencies", row: 90 }; }, /GOLD/],
  ["a currency with another scale", (f) => { const c = f.currencies.find((x) => x.code === "USDC")!; c.scale = 2; return { ...c.at, column: "Scale" }; }, /6/],

  ["a duplicate account key", (f) => { f.accounts[1]!.key = f.accounts[0]!.key; return { ...f.accounts[1]!.at, column: "Key" }; }, /ya se usó/],
  ["a duplicate category key", (f) => { f.categories[1]!.key = f.categories[0]!.key; return { ...f.categories[1]!.at, column: "Key" }; }, /ya se usó/],
  ["a duplicate operation key", (f) => { f.operations[1]!.key = f.operations[0]!.key; return { ...f.operations[1]!.at, column: "Key" }; }, /ya se usó/],
  ["a duplicate rate key", (f) => { f.rates[1]!.key = f.rates[0]!.key; return { ...f.rates[1]!.at, column: "Key" }; }, /ya se usó/],
  ["an unknown parent", (f) => { const a = named(f.accounts, "A bakery"); a.parent = "CAT-99"; return { ...a.at, column: "Parent" }; }, /CAT-99/],
  ["a parent of another kind", (f) => { const a = named(f.accounts, "A bakery"); a.parent = named(f.accounts, "Salary").key; return { ...a.at, column: "Parent" }; }, /misma clase/],
  ["a system parent", (f) => { const a = named(f.accounts, "A bakery"); a.parent = named(f.accounts, "Gastos").key; return { ...a.at, column: "Parent" }; }, /sistema/],
  ["accounts that are each other's parent", (f) => { const [a, b] = [named(f.accounts, "A bakery"), named(f.accounts, "Food")]; b.parent = a.key; return { sheet: "Accounts", column: "Parent" }; }, /vuelve a sí misma/],
  ["an unknown system key", (f) => { named(f.accounts, "Wallet").systemKey = "MINE"; return { ...named(f.accounts, "Wallet").at, column: "System" }; }, /MINE/],
  ["a system key used twice", (f) => { const a = named(f.accounts, "Ingresos"); a.systemKey = named(f.accounts, "Gastos").systemKey!; return { ...a.at, column: "System" }; }, /ya se usó/],
  ["a system account of the wrong kind", (f) => { const a = named(f.accounts, "Gastos"); a.kind = "INCOME"; return { ...a.at, column: "Kind" }; }, /Gasto/],
  ["an account in an unknown currency", (f) => { const a = named(f.accounts, "Wallet"); a.currency = "ZZZ"; return { ...a.at, column: "Currency" }; }, /ZZZ/],
  ["an account name that is too long", (f) => { const a = named(f.accounts, "Wallet"); a.name = "x".repeat(121); return { ...a.at, column: "Name" }; }, /120/],
  ["text the database cannot store", (f) => { const a = named(f.accounts, "Wallet"); a.name = "a\u0000b"; return { ...a.at, column: "Name" }; }, /carácter/],
  ["a closed account that still holds money", (f) => { const a = named(f.accounts, "Wallet"); a.status = "CLOSED"; return { ...a.at, column: "Status" }; }, /todavía tiene saldo/],

  ["a category name that is too long", (f) => { const c = named(f.categories, "Comida"); c.name = "x".repeat(41); return { ...c.at, column: "Name" }; }, /40/],
  ["a category the file does not list", (f) => { const o = row(f.operations, "INCOME"); o.category = "CAT-99"; return { ...o.at, column: "Category" }; }, /CAT-99/],
  ["a live movement under a deleted category", (f) => { const c = named(f.categories, "Comida"); c.status = "DELETED"; return { ...c.at, column: "Status" }; }, /está Eliminada pero todavía tiene movimientos/],

  ["a rate of a currency against itself", (f) => { f.rates[0]!.quote = f.rates[0]!.base; return { ...f.rates[0]!.at, column: "Quote" }; }, /deben ser distintas/],
  ["a rate that corrects an unknown one", (f) => { f.rates[1]!.supersedes = "RATE-9"; return { ...f.rates[1]!.at, column: "Supersedes" }; }, /RATE-9/],
  ["rates that correct each other", (f) => { f.rates[0]!.supersedes = f.rates[1]!.key; return { sheet: "Rates", column: "Supersedes" }; }, /vuelve a sí misma/],
  ["a rate that corrects one of another source", (f) => { f.rates[1]!.source = "BLUE"; return { ...f.rates[1]!.at, column: "Supersedes" }; }, /fuente/],
  ["a rate too large to store", (f) => { f.rates[0]!.rate = "1".repeat(21); return { ...f.rates[0]!.at, column: "Rate" }; }, /20 dígitos/],

  ["a payload that is not a command", (f) => { f.operations[0]!.payload = { type: "OPENING_BALANCE", surprise: 1 }; return { ...f.operations[0]!.at, column: "Payload" }; }, /accountId/],
  ["a payload with an idempotency key of its own", (f) => { f.operations[0]!.payload.idempotencyKey = "x"; return { ...f.operations[0]!.at, column: "Payload" }; }, /idempotencyKey/],
  ["an account key the file does not define", (f) => { f.operations[0]!.payload.accountId = "ACC-99"; return { ...f.operations[0]!.at, column: "Payload" }; }, /ACC-99/],
  ["a currency the catalog does not have", (f) => { f.operations[0]!.payload.amount = { currency: "ZZZ", amount: "1" }; return { ...f.operations[0]!.at, column: "Payload" }; }, /ZZZ/],
  ["a type that differs from the payload", (f) => { f.operations[0]!.type = "INCOME"; return { ...f.operations[0]!.at, column: "Type" }; }, /columna Datos/],
  ["a date that differs from the payload", (f) => { f.operations[0]!.effectiveAt = "2026-03-10T09:00:01.000Z"; return { ...f.operations[0]!.at, column: "EffectiveAt" }; }, /columna Datos/],
  ["a description that differs from the payload", (f) => { f.operations[0]!.description = "other"; return { ...f.operations[0]!.at, column: "Description" }; }, /columna Datos/],
  ["a reference that differs from the payload", (f) => { const o = row(f.operations, "INCOME"); o.externalRef = "PAY-2"; return { ...o.at, column: "ExternalRef" }; }, /columna Datos/],
  ["a reference used twice", (f) => { const o = row(f.operations, "INCOME", 1); o.externalRef = "PAY-1"; o.payload.externalRef = "PAY-1"; return { ...o.at, column: "ExternalRef" }; }, /ya se usó/],
  ["a payload amount that could be thousands", (f) => { f.operations[0]!.payload.amount = { currency: "ARS", amount: "50.000" }; return { ...f.operations[0]!.at, column: "Payload" }; }, /amount\.amount: "50\.000" .*50000.*50\b/],
  ["a payload rate that could be thousands", (f) => { const o = row(f.operations, "INCOME"); o.payload.rateOverrides = [{ base: "USDC", quote: "ARS", rate: "1.200", reason: "x" }]; return { ...o.at, column: "Payload" }; }, /rateOverrides\.0\.rate: "1\.200" .*1200.*1\.2\b/],
  ["an amount too large to store", (f) => { f.operations[0]!.payload.amount = { currency: "ARS", amount: "9".repeat(21) }; return { ...f.operations[0]!.at, column: "Payload" }; }, /20 dígitos/],
  ["an amount whose value is too large to store", (f) => { const o = row(f.operations, "INCOME", 1); o.payload.rateOverrides = [{ base: "USDC", quote: "ARS", rate: "9".repeat(20), reason: "x" }]; o.payload.incomeLines = [{ accountId: named(f.accounts, "Salary").key, amount: { currency: "USDC", amount: "100" } }]; return { ...o.at, column: "Payload" }; }, /20 dígitos/],
  ["a missing rate", (f) => { const o = row(f.operations, "INCOME"); delete o.payload.rateOverrides; return { ...o.at, column: "Payload" }; }, /USDC\/ARS.*rateOverrides/],
  ["an amount with too many decimals", (f) => { f.operations[0]!.payload.amount = { currency: "ARS", amount: "1.005" }; return { ...f.operations[0]!.at }; }, /decimales/],
  ["units the account never had", (f) => { const o = f.operations.find((x) => x.type === "EXPENSE")!; o.payload.lines = [{ accountId: named(f.accounts, "Food").key, amount: { currency: "USDC", amount: "9999" } }]; return { ...o.at }; }, /solo tienen/],
  ["operations out of order", (f) => { const o = f.operations.find((x) => x.type === "CONVERSION")!; o.effectiveAt = "2026-03-10T09:45:00.000Z"; o.payload.effectiveAt = o.effectiveAt; return { ...o.at }; }, /ya tiene movimientos de lotes en USDC/],
  ["lot places used twice", (f) => { const o = row(f.operations, "INCOME", 1); o.lotOrder = row(f.operations, "INCOME").lotOrder!; return { ...o.at, column: "LotOrder" }; }, /ya se usó/],
  ["lot places that do not match the lots", (f) => { const o = row(f.operations, "INCOME", 1); o.lotOrder = [...o.lotOrder!, 500]; return { ...o.at, column: "LotOrder" }; }, /1 lote/],

  ["a reversal of an unknown operation", (f) => { const o = row(f.operations, "REVERSAL"); o.reverses = "OP-99"; o.payload.reversesOperationId = "OP-99"; return { ...o.at, column: "Reverses" }; }, /OP-99/],
  ["a reversal that differs from its payload", (f) => { const o = row(f.operations, "REVERSAL"); o.reverses = "OP-1"; return { ...o.at, column: "Reverses" }; }, /columna Datos/],
  ["a reversal of a reversal", (f) => { const [a, b] = [row(f.operations, "REVERSAL"), row(f.operations, "REVERSAL", 1)]; b.reverses = a.key; b.payload.reversesOperationId = a.key; return { ...b.at, column: "Reverses" }; }, /es una anulación/],
  ["a second reversal of one operation", (f) => { const [a, b] = [row(f.operations, "REVERSAL"), row(f.operations, "REVERSAL", 1)]; b.reverses = a.reverses!; b.payload.reversesOperationId = a.reverses; return { ...b.at, column: "Reverses" }; }, /ya se anuló/],
  ["a reversal above the operation it reverses", (f) => { const o = row(f.operations, "REVERSAL"); const last = f.operations.at(-1)!; o.reverses = last.key; o.payload.reversesOperationId = last.key; return { ...o.at, column: "Reverses" }; }, /arriba/],
  ["a reversal without a date in its payload", (f) => { const o = row(f.operations, "REVERSAL"); o.payload.effectiveAt = null; return { ...o.at, column: "Payload" }; }, /effectiveAt/],
  ["a reversal dated before its original", (f) => { const o = row(f.operations, "REVERSAL"); o.effectiveAt = "2026-03-01T00:00:00.000Z"; o.payload.effectiveAt = o.effectiveAt; return { ...o.at }; }, /anterior al asiento que anula/],
  ["a correction of an unknown operation", (f) => { const o = f.operations.find((x) => x.supersedes)!; o.supersedes = "OP-99"; return { ...o.at, column: "Supersedes" }; }, /OP-99/],
  ["a correction of an operation that still stands", (f) => { const o = f.operations.find((x) => x.supersedes)!; o.supersedes = f.operations[0]!.key; return { ...o.at, column: "Supersedes" }; }, /no está anulada/],

  ["a journal total that was changed", (f) => { const j = f.journal.find((x) => x.accountKey === named(f.accounts, "Wallet").key)!; j.functional = `${j.functional}1`; return { ...j.at }; }, /Wallet/],
  ["a journal total that is off by thousands, quoted as people write it", (f) => { const j = f.journal.find((x) => x.accountKey === named(f.accounts, "Cash ARS").key)!; j.native = "1234567.5"; return { ...j.at, column: "Native" }; }, /Control indica 1\.234\.567,5 \(/],
  ["a journal total that is missing", (f) => { const key = named(f.accounts, "Salary").key; f.journal = f.journal.filter((j) => j.accountKey !== key); return { sheet: "Journal" }; }, /Salary/],
  ["a journal total for an account that did not move", (f) => { f.journal.push({ at: { sheet: "Journal", row: 90 }, accountKey: named(f.accounts, "Ingresos").key, currency: "ARS", native: "5", functional: "5" }); return { sheet: "Journal", row: 90 }; }, /Ingresos/],
  ["a journal total for an unknown account", (f) => { f.journal[0]!.accountKey = "ACC-99"; return { ...f.journal[0]!.at, column: "AccountKey" }; }, /ACC-99/],
];

describe("importWorkbook refuses", () => {
  it.each(REJECTED)("%s", async (_title, change, message) => {
    const { data, doImport, world } = await setup();
    const file = structuredClone(data);
    const expected = change(file);
    const ledgers = [...world.state.ledgers.keys()];

    const error = await doImport({ data: file }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WorkbookError);
    const issues = (error as WorkbookError).issues.map(inCodeNames);
    const place = typeof expected === "string" ? { sheet: expected } : expected;
    const found = issues.filter((i) => Object.entries(place).every(([k, v]) => i[k as keyof WorkbookIssue] === v));
    expect(found.map((i) => i.message).join("\n"), JSON.stringify(issues, null, 1)).toMatch(message);
    expect(JSON.stringify(issues), "no database id reaches the user").not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect([...world.state.ledgers.keys()]).toEqual(ledgers);
  });

  it("reports every problem it can find before posting, up to a limit", async () => {
    const { data, doImport } = await setup();
    const file = structuredClone(data);
    file.operations[0]!.payload.accountId = "ACC-99";
    file.rates[0]!.quote = "ZZZ";
    file.journal = Array.from({ length: MAX_ISSUES * 2 }, (_, i) => ({ at: { sheet: "Journal", row: i + 2 }, accountKey: `NO-${i}`, currency: "ARS", native: "0", functional: "0" }));
    const { issues } = (await doImport({ data: file }).catch((e: unknown) => e)) as WorkbookError;
    expect(new Set(issues.map((i) => i.sheet))).toEqual(new Set(["Tipos de cambio", "Operaciones", "Control"]));
    expect(issues).toHaveLength(MAX_ISSUES + 1);
  });

  it.each<[string, (data: WorkbookData) => void, WorkbookIssue["sheet"], string, RegExp]>([
    ["a missing rate", (f) => void delete row(f.operations, "INCOME").payload.rateOverrides, "Operaciones", "Datos", /la hoja Tipos de cambio no se usa/],
    ["lot places that do not match the lots", (f) => void row(f.operations, "INCOME", 1).lotOrder!.push(500), "Operaciones", "Orden de lotes", /pero Orden de lotes tiene/],
    ["a journal total that is off", (f) => void (f.journal[0]!.native = "1234567.5"), "Control", "Saldo en su moneda", /: Control indica/],
    ["a closed account that still holds money", (f) => void (named(f.accounts, "Wallet").status = "CLOSED"), "Cuentas", "Estado", /está Cerrada/],
    ["an unknown parent", (f) => void (named(f.accounts, "A bakery").parent = "CTA-99"), "Cuentas", "Cuenta superior", /ninguna fila de Cuentas tiene la clave/],
    ["an unknown category", (f) => void (row(f.operations, "INCOME").category = "CAT-99"), "Operaciones", "Categoría", /ninguna fila de Categorías tiene la clave/],
    ["a live movement under a deleted category", (f) => void (named(f.categories, "Comida").status = "DELETED"), "Categorías", "Estado", /está Eliminada/],
    ["a type that differs from the payload", (f) => void (f.operations[0]!.type = "INCOME"), "Operaciones", "Tipo", /no coincide con la columna Datos/],
    ["a system account of the wrong kind", (f) => void (named(f.accounts, "Gastos").kind = "INCOME"), "Cuentas", "Tipo", /la cuenta de sistema "Gastos" es Gasto/],
    ["a system value used twice", (f) => void (named(f.accounts, "Ingresos").systemKey = named(f.accounts, "Gastos").systemKey!), "Cuentas", "Sistema", /la clave de sistema "Gastos" ya se usó/],
  ])("names sheets, columns and values as the file shows them: %s", async (_title, damage, sheet, column, message) => {
    const { data, doImport } = await setup();
    const file = structuredClone(data);
    damage(file);
    const { issues } = (await doImport({ data: file }).catch((e: unknown) => e)) as WorkbookError;
    expect(issues).toContainEqual(expect.objectContaining({ sheet, column, message: expect.stringMatching(message) }));
  });

  it("another rule version is reported alone: it explains every other difference", async () => {
    const { data, doImport } = await setup();
    const file = structuredClone(data);
    file.meta.ruleVersion = 2;
    for (const o of file.operations) o.ruleVersion = 2;
    const { issues } = (await doImport({ data: file }).catch((e: unknown) => e)) as WorkbookError;
    expect(issues).toHaveLength(1);
  });
});
