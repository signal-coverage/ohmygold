import { z } from "zod";
import { normalizeCategoryName } from "@/server/application/categories/consts";
import { currencyCodesOf } from "@/server/application/context";
import { OutOfOrderLotActivityError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import type { Actor, Ids, LedgerRecord, LedgerTx } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_OPENED_AT, SYSTEM_ACCOUNT_SPECS } from "@/server/application/system-keys";
import { liveMovementsByCategory } from "@/server/application/use-cases/categories-shared";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { postInTx } from "@/server/application/use-cases/post-in-tx";
import { replayStore } from "@/server/application/use-cases/replay-store";
import { reverseInTx } from "@/server/application/use-cases/reverse-in-tx";
import type { WorkbookIssue } from "@/server/application/workbook/errors";
import { collectIssues, shownIssue } from "@/server/application/workbook/issues";
import { mapAccountRefs } from "@/server/application/workbook/keys";
import type { AccountRow, JournalRow, OperationRow, WorkbookData } from "@/server/application/workbook/model";
import { planImport, type ImportPlan, type PlannedOperation } from "@/server/application/workbook/plan-import";
import { columnLabel, sheetLabel, systemLabel, valueLabel } from "@/server/application/workbook/schema";
import { accountTotals, type AccountTotal } from "@/server/application/workbook/totals";
import { DomainError, d, type Lot, type PostedEntry } from "@/server/domain";
import { figureText } from "@/server/domain/money/number-format";

/** What a preview and an import both take. */
export const workbookInput = {
  name: z.string().trim().min(1, "no puede estar vacío").max(120),
  /** SHA-256 of the file. */
  fileHash: z.string().regex(/^[0-9a-f]{64}$/, "debe ser un hash SHA-256 en hexadecimal en minúsculas"),
};

export interface ImportSummary {
  /** Accounts and categories. */
  accounts: number;
  /** Operations that are not reversals. */
  operations: number;
  reversals: number;
  rates: number;
  /** Journal entries posted: 0 when the file was refused. */
  entries: number;
}

export type ImportedBalance = Omit<JournalRow, "at">;

export interface ReplayResult {
  /** When there is any, the caller must roll back: the ledger is incomplete or wrong. */
  issues: WorkbookIssue[];
  summary: ImportSummary;
  /** What each account holds after the replay, per currency; empty when an operation could not be posted. */
  balances: ImportedBalance[];
}

/**
 * Builds a ledger from a workbook inside a `create` unit of work. Every operation goes through the same rules as one a
 * user posts, with the rates the file states, and the balances that result must equal the file's Journal. A problem with
 * the file comes back as issues; any other failure throws.
 */
export async function replayWorkbook(tx: LedgerTx, deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; name: string; fileHash: string; data: WorkbookData }): Promise<ReplayResult> {
  const { ledgerId, actor, name, fileHash, data } = input;
  const reversals = data.operations.filter((o) => o.type === "REVERSAL").length;
  const summary: ImportSummary = {
    accounts: data.accounts.length + data.categories.length,
    operations: data.operations.length - reversals,
    reversals,
    rates: data.rates.length,
    entries: 0,
  };

  const { plan, issues } = planImport(data, await tx.currencies.all());
  if (!plan) return { issues, summary, balances: [] };

  const { functionalCurrency, exportCode } = data.meta;
  await tx.ledgers.create({ id: ledgerId, name, functionalCurrency, sourceExportCode: exportCode });
  await tx.members.add(actor.userId, "OWNER");
  const ledger = await tx.ledgers.get();
  if (!ledger) throw new StoreInvariantError(`ledger ${ledgerId} does not exist after creating it`);

  const store = replayStore(tx);
  const accountIds = await createAccounts(store, deps.ids, plan);
  const categoryIds = await createCategories(store, deps.ids, plan);
  await createRates(store, deps.ids, plan);

  const refused = await postAll(store, deps, { ledger, plan, accountIds, categoryIds });
  if (refused) return { issues: [refused], summary, balances: [] };

  const entries = await tx.entries.all();
  const totals = accountTotals(entries);
  const names = await accountNames(tx, accountIds);
  const balances = totals.map((t) => ({ accountKey: names.keyOf(t.accountId), currency: t.currency, native: t.native.toFixed(), functional: t.functional.toFixed() }));
  const result = { summary: { ...summary, entries: data.operations.length }, balances };

  const differences = [
    ...journalIssues(data.journal, balances, names.label),
    ...closedAccountIssues(plan, accountIds, totals, await store.lots.all()),
    ...deletedCategoryIssues(plan, categoryIds, entries, await tx.categories.labels()),
  ];
  if (differences.length > 0) return { ...result, issues: collectIssues((found) => differences.forEach((i) => found.add(i))).issues };

  for (const row of plan.accounts) if (row.status === "CLOSED") await tx.accounts.update(idOf(accountIds, row.key), { status: "CLOSED" });
  // Only now: the movements no longer in effect under them had to be posted first, and a deleted one takes none.
  for (const row of plan.categories) if (row.status === "DELETED") await tx.categories.update(idOf(categoryIds, row.key), { status: "DELETED" });
  await tx.imports.add({ id: deps.ids.newId(), exportCode, fileHash, importedAt: deps.clock.now(), resultingLedgerId: ledgerId, createdBy: actor.userId });
  await tx.audit.append({
    actorId: actor.userId,
    action: "LEDGER_IMPORTED",
    entityType: "ledger",
    entityId: ledgerId,
    after: { name, functionalCurrency, exportCode, fileHash, ...result.summary },
  });
  return { ...result, issues: [] };
}

function idOf(ids: ReadonlyMap<string, string>, key: string): string {
  const id = ids.get(key);
  if (id === undefined) throw new StoreInvariantError(`the import refers to "${key}" before storing it`);
  return id;
}

/** `key -> id` of every account of the file. The system accounts it leaves out are created too. */
async function createAccounts(tx: LedgerTx, ids: Ids, plan: ImportPlan): Promise<Map<string, string>> {
  const idByKey = new Map<string, string>();
  const create = async (row: AccountRow, extra: { parentId?: string; systemKey?: string }) => {
    const id = ids.newId();
    const { kind, currency, openedAt } = row;
    await tx.accounts.create({ id, kind, name: row.name.trim(), subtype: row.subtype.trim(), openedAt, ...(currency !== undefined && { currency }), ...extra });
    idByKey.set(row.key, id);
  };
  for (const [systemKey, row] of plan.system) await create(row, { systemKey });
  for (const { key: systemKey, kind, name, subtype } of SYSTEM_ACCOUNT_SPECS) {
    if (!plan.system.has(systemKey)) await tx.accounts.create({ id: ids.newId(), kind, name, subtype, systemKey, openedAt: SYSTEM_ACCOUNT_OPENED_AT });
  }
  for (const row of plan.accounts) await create(row, row.parent === undefined ? {} : { parentId: idOf(idByKey, row.parent) });
  return idByKey;
}

/** `key -> id` of every category of the file, all in use: see where the deleted ones are marked. */
async function createCategories(tx: LedgerTx, ids: Ids, plan: ImportPlan): Promise<Map<string, string>> {
  const idByKey = new Map<string, string>();
  for (const { key, type, name, icon, colour } of plan.categories) {
    const id = ids.newId();
    await tx.categories.create({ id, type, name: normalizeCategoryName(name), icon, colour });
    idByKey.set(key, id);
  }
  return idByKey;
}

async function createRates(tx: LedgerTx, ids: Ids, plan: ImportPlan): Promise<void> {
  const idByKey = new Map<string, string>();
  for (const { key, base, quote, rate, effectiveAt, source, sourceType, supersedes } of plan.rates) {
    const id = ids.newId();
    await tx.rates.add({
      id,
      base,
      quote,
      rate: d(rate),
      effectiveAt: new Date(effectiveAt),
      source: source.trim(),
      sourceType,
      ...(supersedes !== undefined && { supersedesId: idOf(idByKey, supersedes) }),
    });
    idByKey.set(key, id);
  }
}

/**
 * Lot ids that sort as `LotOrder` says, because FIFO breaks ties by id: the first 48 bits are the place and the rest is
 * random. A lot without a place goes after every lot so far.
 */
function lotIdSource(ids: Ids) {
  let highest = 0;
  return (row: OperationRow): Ids & { created(): number } => {
    let created = 0;
    return {
      created: () => created,
      newId: () => {
        const place = row.lotOrder?.[created++] ?? highest + 1;
        highest = Math.max(highest, place);
        const hex = place.toString(16).padStart(12, "0");
        return `${hex.slice(0, 8)}-${hex.slice(8)}-8${ids.newId().slice(15)}`;
      },
    };
  };
}

/** Posts the operations in file order. Stops at the first the rules refuse: what follows was meant to build on it. */
async function postAll(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledger: LedgerRecord; plan: ImportPlan; accountIds: ReadonlyMap<string, string>; categoryIds: ReadonlyMap<string, string> },
): Promise<WorkbookIssue | undefined> {
  const { ledger, plan, accountIds, categoryIds } = input;
  const operationIds = new Map<string, string>();
  const keys = new Map([...accountIds].map(([key, id]) => [id, key]));
  const lotIdsFor = lotIdSource(deps.ids);

  for (const planned of plan.operations) {
    const { row } = planned;
    const original = {
      ...(row.originalRecordedAt !== undefined && { recordedAt: new Date(row.originalRecordedAt) }),
      ...(row.originalCreatedBy !== undefined && { createdBy: row.originalCreatedBy }),
    };
    try {
      if (planned.kind === "REVERSAL") {
        const { reversalOperationId, entryId } = await reverseInTx(tx, deps, {
          ledger,
          operationId: idOf(operationIds, planned.reverses),
          idempotencyKey: `import:${row.key}`,
          reason: planned.reason,
          requestedEffectiveAt: planned.effectiveAt,
          original,
        });
        operationIds.set(row.key, reversalOperationId);
        keys.set(entryId, row.key);
      } else {
        const lotIds = lotIdsFor(row);
        const { operationId, entryId } = await postInTx(tx, deps, {
          ledger,
          command: mapAccountRefs(planned.command, (key) => idOf(accountIds, key)),
          ...(row.category !== undefined && { categoryId: idOf(categoryIds, row.category) }),
          ...(row.supersedes !== undefined && { supersedes: { operationId: idOf(operationIds, row.supersedes) } }),
          original,
          lotIds,
        });
        operationIds.set(row.key, operationId);
        keys.set(entryId, row.key);
        if (row.lotOrder && row.lotOrder.length !== lotIds.created()) {
          return shownIssue({ ...row.at, column: "LotOrder", message: `la operación crea ${lotIds.created()} lote(s), pero ${columnLabel("LotOrder")} tiene ${row.lotOrder.length}; déjelo vacío si escribió la fila usted` });
        }
      }
    } catch (error) {
      if (!isRefusal(error)) throw error;
      return shownIssue({ ...row.at, ...refusal(error, planned, ledger.functional.code, keys) });
    }
  }
  return undefined;
}

/** Errors that blame the operation, as opposed to a failure of the application or its store. */
const isRefusal = (error: unknown): error is Error => error instanceof DomainError || error instanceof ValidationError || error instanceof OutOfOrderLotActivityError;

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

function refusal(error: Error, planned: PlannedOperation, functional: string, keys: ReadonlyMap<string, string>): Pick<WorkbookIssue, "column" | "message"> {
  if (planned.kind === "POST" && error instanceof DomainError && error.code === "RATE_NOT_FOUND") {
    const stated = new Set((planned.command.rateOverrides ?? []).filter((o) => o.quote === functional).map((o) => o.base));
    const missing = currencyCodesOf(planned.command).filter((code) => code !== functional && !stated.has(code));
    return { column: "Payload", message: `falta un tipo de cambio para ${missing.map((code) => `${code}/${functional}`).join(", ")}: indíquelo en rateOverrides (la hoja ${sheetLabel("Rates")} no se usa para registrar operaciones)` };
  }
  return { message: error.message.replace(UUID, (id) => keys.get(id) ?? "…") };
}

/** Accounts of the new ledger as the file calls them. One the file has no row for goes by what `Sistema` would say. */
async function accountNames(tx: LedgerTx, accountIds: ReadonlyMap<string, string>): Promise<{ keyOf(id: string): string; label(key: string): string }> {
  const keys = new Map([...accountIds].map(([key, id]) => [id, key]));
  const info = await tx.accounts.info();
  const system = (key: string | undefined) => (key === undefined ? undefined : systemLabel(key));
  const keyById = new Map(info.map((a) => [a.id, keys.get(a.id) ?? system(a.systemKey) ?? a.name]));
  const labels = new Map(info.map((a) => [keyById.get(a.id)!, keys.has(a.id) ? `"${a.name}" (${keys.get(a.id)})` : `"${a.name}" (no está en el archivo: ${columnLabel("System")} ${system(a.systemKey)})`]));
  return { keyOf: (id) => keyById.get(id) ?? "…", label: (key) => labels.get(key) ?? `"${key}"` };
}

/** A balance missing on either side counts as zero. */
function journalIssues(journal: readonly JournalRow[], balances: readonly ImportedBalance[], label: (key: string) => string): WorkbookIssue[] {
  const id = (r: { accountKey: string; currency: string }) => JSON.stringify([r.accountKey, r.currency]);
  const computed = new Map(balances.map((b) => [id(b), b]));
  const listed = new Set(journal.map(id));
  const say = (r: { native: string; functional: string }) => `${figureText(d(r.native).toFixed())} (funcional ${figureText(d(r.functional).toFixed())})`;

  const wrong = journal.flatMap((row): WorkbookIssue[] => {
    const actual = computed.get(id(row)) ?? { native: "0", functional: "0" };
    const [native, functional] = [d(row.native).equals(d(actual.native)), d(row.functional).equals(d(actual.functional))];
    if (native && functional) return [];
    return [{ ...row.at, column: native ? "Functional" : "Native", message: `${label(row.accountKey)} en ${row.currency}: ${sheetLabel("Journal")} indica ${say(row)}, las operaciones dan ${say(actual)}` }];
  });
  const missing = balances
    .filter((b) => !listed.has(id(b)) && !(d(b.native).isZero() && d(b.functional).isZero()))
    .map((b): WorkbookIssue => ({ sheet: "Journal", message: `${label(b.accountKey)} en ${b.currency}: ${sheetLabel("Journal")} no tiene fila, las operaciones dan ${say(b)}` }));
  return [...wrong, ...missing];
}

/** Deleting needs no live movement under the category, as it does for a user. */
function deletedCategoryIssues(plan: ImportPlan, categoryIds: ReadonlyMap<string, string>, entries: readonly PostedEntry[], labels: ReadonlyMap<string, string>): WorkbookIssue[] {
  const movements = liveMovementsByCategory(entries, labels);
  return plan.categories
    .filter((row) => row.status === "DELETED" && movements.has(idOf(categoryIds, row.key)))
    .map((row) => ({ ...row.at, column: "Status", message: `la categoría "${row.name}" está ${valueLabel("DELETED")} pero todavía tiene movimientos vigentes` }));
}

/** Closing needs an empty account, as it does for a user. */
function closedAccountIssues(plan: ImportPlan, accountIds: ReadonlyMap<string, string>, totals: readonly AccountTotal[], lots: readonly Lot[]): WorkbookIssue[] {
  const holding = new Set([
    ...totals.filter((t) => !t.native.isZero() || !t.functional.isZero()).map((t) => t.accountId),
    ...lots.filter((l) => !l.voided && l.qtyRemaining.greaterThan(0)).map((l) => l.accountId),
  ]);
  return plan.accounts
    .filter((row) => row.status === "CLOSED" && holding.has(idOf(accountIds, row.key)))
    .map((row) => ({ ...row.at, column: "Status", message: `la cuenta "${row.name}" está ${valueLabel("CLOSED")} pero todavía tiene saldo después de la última operación` }));
}
