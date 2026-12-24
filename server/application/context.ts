import type { PostCommand } from "@/server/application/commands";
import { OutOfOrderLotActivityError } from "@/server/application/errors";
import type { Ids, LedgerRecord, LedgerTx, OperationRecord } from "@/server/application/ports";
import { SYSTEM_ACCOUNT_OPENED_AT, fxClearingSpec, systemAccountsFor } from "@/server/application/system-keys";
import { lookupRate, type Account, type ExchangeRate, type PlannedEntry, type PostingContext } from "@/server/domain";

export const DAY_MS = 86_400_000;

const pairKey = (a: string, b: string): string => [a, b].sort().join("/");

/** Every currency code a command mentions, once. */
export function currencyCodesOf(command: PostCommand): string[] {
  const codes = new Set<string>();
  const add = (money: { currency: string } | undefined) => {
    if (money) codes.add(money.currency);
  };
  switch (command.type) {
    case "OPENING_BALANCE":
      add(command.amount);
      if (command.cost?.kind === "EXPLICIT") add(command.cost.functional);
      break;
    case "INCOME":
      for (const line of [...command.incomeLines, ...(command.deductionLines ?? [])]) add(line.amount);
      break;
    case "EXPENSE":
      for (const line of command.lines) add(line.amount);
      break;
    case "TRANSFER":
      add(command.amount);
      add(command.fee?.amount);
      break;
    case "CONVERSION":
      add(command.from);
      add(command.to);
      add(command.executedFunctional);
      add(command.fee?.amount);
      break;
    case "ADJUSTMENT":
      add(command.amount);
      break;
  }
  return [...codes];
}

/** A conversion routes through an FX clearing account of each currency involved, the functional one included. */
export function fxClearingCodes(command: PostCommand, functionalCode: string): string[] {
  if (command.type !== "CONVERSION") return [];
  return [...new Set([command.from.currency, command.to.currency, functionalCode])];
}

/** Creates the `FX_CLEARING:<code>` system accounts that are missing. Safe to call repeatedly. */
export async function ensureFxClearing(tx: LedgerTx, codes: readonly string[], ids: Ids): Promise<void> {
  if (codes.length === 0) return;
  const existing = await tx.accounts.systemKeys();
  for (const code of new Set(codes)) {
    const spec = fxClearingSpec(code);
    if (existing.has(spec.key)) continue;
    await tx.accounts.create({
      id: ids.newId(),
      kind: spec.kind,
      name: spec.name,
      subtype: spec.subtype,
      currency: code,
      systemKey: spec.key,
      openedAt: SYSTEM_ACCOUNT_OPENED_AT,
    });
  }
}

/**
 * Builds the context the domain planners run in. Rates are read up front (one query per currency against the
 * functional one) but looked up lazily, so a missing rate only fails an operation that actually needs it (R5).
 */
export async function loadPostingContext(
  tx: LedgerTx,
  input: { ledger: LedgerRecord; effectiveAt: Date; currencyCodes: readonly string[]; ids: Ids },
): Promise<{ ctx: PostingContext; accounts: ReadonlyMap<string, Account> }> {
  const { ledger, effectiveAt, ids } = input;
  const currencies = new Map((await tx.currencies.all()).map((c) => [c.code, c]));
  const accounts = new Map((await tx.accounts.all()).map((a) => [a.id, a]));
  const system = systemAccountsFor(await tx.accounts.systemKeys());
  const lots = await tx.lots.all();

  const candidatesByPair = new Map<string, ExchangeRate[]>();
  for (const code of new Set(input.currencyCodes)) {
    if (code === ledger.functional.code) continue;
    candidatesByPair.set(pairKey(code, ledger.functional.code), await tx.rates.candidates(code, ledger.functional.code, effectiveAt));
  }
  const maxAgeMs = ledger.rateMaxAgeDays * DAY_MS;

  const ctx: PostingContext = {
    functional: ledger.functional,
    currencies,
    accounts,
    system,
    lots,
    effectiveAt,
    newId: () => ids.newId(),
    resolveRate: ({ base, quote }) =>
      lookupRate(candidatesByPair.get(pairKey(base, quote)) ?? [], { base, quote, at: effectiveAt, source: ledger.defaultRateSource, maxAgeMs }),
  };
  return { ctx, accounts };
}

export const lotKey = (accountId: string, currency: string): string => `${accountId}|${currency}`;

/** The (account, currency) pairs whose lots an entry creates or consumes, in a stable order. */
export function touchedLotKeys(planned: PlannedEntry, ctx: PostingContext): Array<{ accountId: string; currency: string }> {
  const touched = new Map<string, { accountId: string; currency: string }>();
  for (const lot of planned.lotsCreated) touched.set(lotKey(lot.accountId, lot.currency), { accountId: lot.accountId, currency: lot.currency });
  for (const consumption of planned.consumptions) {
    const lot = ctx.lots.find((l) => l.id === consumption.lotId);
    if (lot) touched.set(lotKey(lot.accountId, lot.currency), { accountId: lot.accountId, currency: lot.currency });
  }
  return [...touched.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, value]) => value);
}

/**
 * Lots are costed in the order activity is entered, so an entry may not touch an account's lots earlier than that
 * account and currency's latest lot activity. `activity` is keyed `${accountId}|${currency}`.
 */
export function assertLotChronology(planned: PlannedEntry, ctx: PostingContext, activity: ReadonlyMap<string, Date>): void {
  for (const { accountId, currency } of touchedLotKeys(planned, ctx)) {
    const latest = activity.get(lotKey(accountId, currency));
    if (latest && ctx.effectiveAt.getTime() < latest.getTime()) throw new OutOfOrderLotActivityError(accountId, currency, latest);
  }
}

export interface DuplicateWarning {
  operationId: string;
  reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION";
}

export function duplicateWarnings(found: readonly OperationRecord[]): DuplicateWarning[] {
  return found.map((o) => ({ operationId: o.id, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }));
}
