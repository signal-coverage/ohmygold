import { z } from "zod";
import { LedgerNotFoundError, ValidationError } from "@/server/application/errors";
import type { AccountInfo, Actor, CategoryRecord, LedgerRecord, OperationRecord } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { movementsByCurrency, orderByUse } from "@/server/application/wallet/currency-order";
import { visibleEntries, visibleRates, type Currency, type ExchangeRate, type PostedEntry, type ValuationPolicy } from "@/server/domain";

const DAY_MS = 24 * 3600 * 1000;
/** Far enough that no entry is "future": statements and journals list everything up to their own range. */
const NO_LIMIT = new Date(8.64e15);

/** Local calendar date `YYYY-MM-DD`; rejects impossible dates such as 2026-02-30. */
export const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "debe ser una fecha como 2026-03-31")
  .refine((text) => {
    const [y, m, d] = text.split("-").map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, "no es una fecha del calendario");

export const instant = z.date();
export const currencyCode = z.string().min(1).max(16);

/** The inputs every report shares. */
export const reportBase = {
  ledgerId: z.uuid(),
  actor: z.object({ userId: z.string().min(1) }),
  /** R18: what the ledger said at that recording time. */
  recordedUpTo: instant.optional(),
};

export const dateRange = { from: localDate, to: localDate };
export function requireOrderedRange(range: { from: string; to: string }): void {
  if (range.from > range.to) throw new ValidationError([`from: ${range.from} es posterior a ${range.to}`]);
}

export interface ReportInput {
  ledgerId: string;
  actor: Actor;
  displayCurrency?: string;
  recordedUpTo?: Date;
}

export interface ReportContext {
  ledger: LedgerRecord;
  accounts: AccountInfo[];
  /** Entries known by `recordedUpTo`, in `seq` order. */
  entries: PostedEntry[];
  /** Every currency the ledger can use. */
  currencies: readonly Currency[];
  /** Their codes, in the order to list them (see `orderByUse`). */
  currencyOrder: string[];
  operations: ReadonlyMap<string, OperationRecord>;
  /** By id, deleted ones included. */
  categories: ReadonlyMap<string, CategoryRecord>;
  /** operationId -> categoryId. */
  labels: ReadonlyMap<string, string>;
  rates: ExchangeRate[];
  /** The input's currency, else the member's setting, else the functional currency. */
  display: Currency;
  functional: Currency;
  policy: ValuationPolicy;
  /** Now on the caller's wall, the frame of `effectiveAt`. */
  now: Date;
  /** The same frame for a real instant such as `recordedUpTo`. */
  toWall: (instant: Date) => Date;
}

/** The category an operation is labelled with, deleted ones included. */
export function categoryOf({ categories, labels }: Pick<ReportContext, "categories" | "labels">, operationId: string): CategoryRecord | undefined {
  const categoryId = labels.get(operationId);
  return categoryId === undefined ? undefined : categories.get(categoryId);
}

/**
 * Loads one consistent snapshot of the ledger (a single REPEATABLE READ read) and hands it to `compute`. Any member may
 * read, an archived ledger included. Reports are pure functions of this snapshot, so they never lock or write.
 */
export async function readReport<T>(deps: UseCaseDeps, input: ReportInput, compute: (context: ReportContext) => T): Promise<T> {
  return deps.uow.run(
    { ledgerId: input.ledgerId, actor: input.actor, mode: "read" },
    async (tx) => {
      const ledger = await tx.ledgers.get();
      if (!ledger) throw new LedgerNotFoundError(input.ledgerId);
      const [accounts, entries, operationList, categoryList, labels, rates, currencies, setting] = await Promise.all([
        tx.accounts.info(),
        tx.entries.all(),
        tx.operations.all(),
        tx.categories.all(),
        tx.categories.labels(),
        tx.rates.all(),
        tx.currencies.all(),
        tx.members.displayCurrency(input.actor.userId),
      ]);
      const code = input.displayCurrency ?? setting ?? ledger.functional.code;
      const display = currencies.find((c) => c.code === code);
      if (!display) throw new ValidationError([`displayCurrency: ${code} no es una moneda de este libro`]);

      const operations = new Map(operationList.map((o) => [o.id, o]));
      const recordedAt = new Map(operationList.map((o) => [o.id, o.recordedAt]));
      const visible = visibleEntries(entries, recordedAt, { asOf: NO_LIMIT, ...(input.recordedUpTo !== undefined && { recordedUpTo: input.recordedUpTo }) });
      return compute({
        ledger,
        accounts,
        entries: visible,
        currencies,
        currencyOrder: orderByUse(currencies, movementsByCurrency(visible)).map((c) => c.code),
        operations,
        categories: new Map(categoryList.map((c) => [c.id, c])),
        labels,
        rates: visibleRates(rates, input.recordedUpTo),
        display,
        functional: ledger.functional,
        policy: { source: ledger.defaultRateSource, maxAgeMs: ledger.rateMaxAgeDays * DAY_MS },
        now: deps.clock.wallNow(),
        toWall: (instant) => new Date(instant.getTime() + deps.clock.wallNow().getTime() - deps.clock.now().getTime()),
      });
    },
    { isolation: "REPEATABLE_READ_READ_ONLY" },
  );
}

/** The entries dated on or before `asOf` (R17: later-dated entries are not part of "now"). */
export const entriesAsOf = (entries: readonly PostedEntry[], asOf: Date): PostedEntry[] => entries.filter((e) => e.effectiveAt.getTime() <= asOf.getTime());
