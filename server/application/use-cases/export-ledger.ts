import { z } from "zod";
import { commandPayload, parsePostCommand, type PostCommand } from "@/server/application/commands";
import { LedgerNotFoundError, StoreInvariantError } from "@/server/application/errors";
import type { AccountInfo, Actor, OperationRecord } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { reversalPayload } from "@/server/application/use-cases/reverse-in-tx";
import { assignKeys, mapAccountRefs } from "@/server/application/workbook/keys";
import type { AccountRow, JournalRow, OperationRow, RowPlace, WorkbookData } from "@/server/application/workbook/model";
import { WORKBOOK_EXTENSION, WORKBOOK_SCHEMA_VERSION, type SheetName } from "@/server/application/workbook/schema";
import { RULE_VERSION, d, toLocalDate, type Decimal, type PostedEntry, type PostedPosting } from "@/server/domain";

const schema = z.object({ ledgerId: z.uuid(), actor: z.object({ userId: z.string().min(1) }) });

const SUMMARY_LENGTH = 500;

/**
 * Copies a whole ledger into the workbook model: every account, rate and operation (reversals and corrections as the
 * pairs they are) plus the totals an import must reproduce. Database ids become local keys. Any member may export, an
 * archived ledger included. The result is a copy, not a backup: importing it creates a new ledger with new ids.
 */
export async function exportLedger(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<{ data: WorkbookData; filename: string }> {
  const { ledgerId, actor } = parseInput(schema, input);

  return deps.uow.run(
    { ledgerId, actor, mode: "read" },
    async (tx) => {
      const ledger = await tx.ledgers.get();
      if (!ledger) throw new LedgerNotFoundError(ledgerId);
      const [currencies, info, rates, operationList, entries, head] = await Promise.all([
        tx.currencies.all(),
        tx.accounts.info(),
        tx.rates.all(),
        tx.operations.all(),
        tx.entries.all(),
        tx.audit.head(),
      ]);

      const ordered = parentsFirst(info);
      const accounts = ordered.filter((a) => !isCategory(a));
      const categories = ordered.filter(isCategory);
      const accountKeys = new Map([...assignKeys("ACC", accounts.map((a) => a.id)), ...assignKeys("CAT", categories.map((a) => a.id))]);
      const rateKeys = assignKeys("RATE", rates.map((r) => r.id));
      // `seq` is the order the ledger was written in, so replaying the rows in file order repeats its history.
      const operationKeys = assignKeys("OP", entries.map((e) => e.operationId));
      const operations = new Map(operationList.map((o) => [o.id, o]));
      const names = new Map(info.map((a) => [a.id, a.name]));

      const toAccountRow = (sheet: SheetName) => (a: AccountInfo, i: number): AccountRow => ({
        at: place(sheet, i),
        key: keyOf(accountKeys, a.id),
        ...(a.parentId !== undefined && { parent: keyOf(accountKeys, a.parentId) }),
        name: a.name,
        kind: a.kind,
        subtype: a.subtype,
        ...(a.currency !== undefined && { currency: a.currency }),
        openedAt: a.openedAt,
        status: a.status,
        ...(a.systemKey !== undefined && { systemKey: a.systemKey }),
      });

      const now = deps.clock.now();
      const data: WorkbookData = {
        meta: {
          schemaVersion: WORKBOOK_SCHEMA_VERSION,
          exportCode: deps.ids.newId(),
          functionalCurrency: ledger.functional.code,
          timezone: ledger.timezone,
          ruleVersion: RULE_VERSION,
          exportedAt: now.toISOString(),
          ...(head && { auditHead: { seq: head.seq, hash: head.hash } }),
        },
        currencies: currencies.map(({ code, kind, scale }, i) => ({ at: place("Currencies", i), code, kind, scale })),
        accounts: accounts.map(toAccountRow("Accounts")),
        categories: categories.map(toAccountRow("Categories")),
        rates: rates.map((r, i) => ({
          at: place("Rates", i),
          key: keyOf(rateKeys, r.id),
          base: r.base,
          quote: r.quote,
          rate: r.rate.toFixed(),
          effectiveAt: r.effectiveAt.toISOString(),
          source: r.source,
          sourceType: r.sourceType,
          ...(r.supersedesId !== undefined && { supersedes: keyOf(rateKeys, r.supersedesId) }),
        })),
        operations: entries.map((entry, i): OperationRow => {
          const operation = operations.get(entry.operationId);
          if (!operation) throw new StoreInvariantError(`entry ${entry.id} has no operation ${entry.operationId}`);
          const { type, payload } = exportedPayload(operation, entry, ledger.functional.code, accountKeys, operationKeys);
          return {
            at: place("Operations", i),
            key: keyOf(operationKeys, operation.id),
            type,
            effectiveAt: operation.effectiveAt.toISOString(),
            description: operation.description,
            ...(operation.externalRef !== undefined && { externalRef: operation.externalRef }),
            ...(operation.evidenceRef !== undefined && { evidenceRef: operation.evidenceRef }),
            ...(operation.reversesOperationId !== undefined && { reverses: keyOf(operationKeys, operation.reversesOperationId) }),
            ...(operation.supersedesOperationId !== undefined && { supersedes: keyOf(operationKeys, operation.supersedesOperationId) }),
            ruleVersion: operation.ruleVersion,
            payload,
            // A correction or an imported operation already points at the very first record.
            originalRecordedAt: (operation.originalRecordedAt ?? operation.recordedAt).toISOString(),
            originalCreatedBy: operation.originalCreatedBy ?? operation.createdBy,
            summary: summaryOf(entry, names),
          };
        }),
        journal: journalRows(entries, [...accounts, ...categories], accountKeys),
      };
      return { data, filename: `ohmygold-${slug(ledger.name)}-${toLocalDate(now, ledger.timezone)}${WORKBOOK_EXTENSION}` };
    },
    { isolation: "REPEATABLE_READ_READ_ONLY" },
  );
}

const isCategory = (a: AccountInfo): boolean => a.kind === "INCOME" || a.kind === "EXPENSE";

/** Data rows start under the header, which is row 1. */
const place = (sheet: SheetName, index: number): RowPlace => ({ sheet, row: index + 2 });

function keyOf(keys: ReadonlyMap<string, string>, id: string): string {
  const key = keys.get(id);
  if (key === undefined) throw new StoreInvariantError(`the export refers to ${id}, which is not part of the ledger`);
  return key;
}

/** Keeps the given order except that an account never comes before its parent. */
function parentsFirst(accounts: readonly AccountInfo[]): AccountInfo[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const placed = new Set<AccountInfo>();
  for (const account of accounts) {
    const pending: AccountInfo[] = [];
    for (let a: AccountInfo | undefined = account; a && !placed.has(a) && !pending.includes(a); a = a.parentId === undefined ? undefined : byId.get(a.parentId)) pending.push(a);
    for (const a of pending.reverse()) placed.add(a);
  }
  return [...placed];
}

function exportedPayload(
  operation: OperationRecord,
  entry: PostedEntry,
  functionalCode: string,
  accountKeys: ReadonlyMap<string, string>,
  operationKeys: ReadonlyMap<string, string>,
): { type: OperationRow["type"]; payload: Record<string, unknown> } {
  if (operation.reversesOperationId !== undefined) {
    // The date is always explicit: a reversal dated "now" must not move when the copy is made.
    const payload = reversalPayload({
      reversesOperationId: keyOf(operationKeys, operation.reversesOperationId),
      reason: operation.description,
      requestedEffectiveAt: operation.effectiveAt,
    });
    return { type: "REVERSAL", payload };
  }
  // The stored payload is the validated command without its key; parsing it again gives the typed command back.
  const command = parsePostCommand({ ...(operation.payload as Record<string, unknown>), idempotencyKey: operation.idempotencyKey });
  const explicit = withExplicitRates(command, entry, functionalCode);
  return { type: command.type, payload: commandPayload(mapAccountRefs(explicit, (id) => keyOf(accountKeys, id))) };
}

/**
 * Writes into the command every rate the operation read from the rate table, so replaying it never looks one up. The
 * postings carry the snapshot. A rate the rules computed from amounts (executed value, lot cost, stated cost) is not an
 * input: it is recognisable as DERIVED without a table row behind it.
 */
function withExplicitRates(command: PostCommand, entry: PostedEntry, functionalCode: string): PostCommand {
  const overrides = [...(command.rateOverrides ?? [])];
  for (const { currency, rate } of entry.postings) {
    const fromTable = rate.origin !== "DERIVED" || rate.rateId !== undefined;
    if (currency.code === functionalCode || !fromTable) continue;
    if (overrides.some((o) => o.base === currency.code && o.quote === functionalCode)) continue;
    overrides.push({
      base: currency.code,
      quote: functionalCode,
      rate: rate.rate.toFixed(),
      reason: `Exported rate from ${rate.source}, effective ${rate.effectiveAt.toISOString()}`,
    });
  }
  const explicit: PostCommand = overrides.length > 0 ? { ...command, rateOverrides: overrides } : command;
  if (explicit.type !== "CONVERSION" || explicit.executedFunctional) return explicit;
  if (explicit.from.currency === functionalCode || explicit.to.currency === functionalCode) return explicit;

  // Between two foreign currencies the spot rate only survives as the executed value, so that is what becomes explicit.
  const received = entry.postings.find((p) => p.accountId === explicit.toAccountId);
  if (!received) throw new StoreInvariantError(`conversion ${entry.operationId} has no posting on the account it converts into`);
  return { ...explicit, executedFunctional: { currency: functionalCode, amount: received.functionalAmount.toFixed() } };
}

function journalRows(entries: readonly PostedEntry[], accounts: readonly AccountInfo[], keys: ReadonlyMap<string, string>): JournalRow[] {
  const totals = new Map<string, Map<string, { native: Decimal; functional: Decimal }>>();
  for (const { accountId, currency, amount, functionalAmount } of entries.flatMap((e) => e.postings)) {
    const byCurrency = totals.get(accountId) ?? new Map<string, { native: Decimal; functional: Decimal }>();
    totals.set(accountId, byCurrency);
    const sum = byCurrency.get(currency.code) ?? { native: d("0"), functional: d("0") };
    byCurrency.set(currency.code, { native: sum.native.plus(amount), functional: sum.functional.plus(functionalAmount) });
  }
  return accounts
    .flatMap((a) =>
      [...(totals.get(a.id) ?? [])]
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([currency, sum]) => ({ accountKey: keyOf(keys, a.id), currency, native: sum.native.toFixed(), functional: sum.functional.toFixed() })),
    )
    .map((row, i) => ({ at: place("Journal", i), ...row }));
}

function summaryOf(entry: PostedEntry, names: ReadonlyMap<string, string>): string {
  const text = entry.postings.map((p: PostedPosting) => `${names.get(p.accountId) ?? "?"} ${p.amount.toFixed()} ${p.currency.code}`).join("; ");
  return text.length <= SUMMARY_LENGTH ? text : `${text.slice(0, SUMMARY_LENGTH - 1)}…`;
}

/** ASCII letters, digits and dashes only: the name ends up in an HTTP header and on any file system. */
function slug(name: string): string {
  const ascii = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return ascii === "" ? "ledger" : ascii;
}
