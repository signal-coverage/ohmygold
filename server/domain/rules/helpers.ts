import { balanceEntry } from "@/server/domain/ledger/balance-entry";
import type { Account, AccountKind, PlannedPosting } from "@/server/domain/ledger/types";
import type { Lot, LotConsumption, LotTake } from "@/server/domain/lots/lots";
import { type Decimal, roundHalfEven } from "@/server/domain/money/decimal";
import type { Currency, Money } from "@/server/domain/money/money";
import { type RateSnapshot, identityRate } from "@/server/domain/rates/rates";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

const IMPLIED_RATE_SCALE = 18;

export function requireAccount(ctx: PostingContext, accountId: string, kinds: readonly AccountKind[]): Account {
  const account = ctx.accounts.get(accountId);
  if (!account) throw new InvalidOperationError(`Cuenta desconocida: ${accountId}`);
  if (!kinds.includes(account.kind)) {
    throw new InvalidOperationError(`La cuenta ${accountId} es ${account.kind}; se esperaba ${kinds.join(" o ")}`);
  }
  return account;
}

export function requirePositive(money: Money, what: string): void {
  if (!money.isPositive()) throw new InvalidOperationError(`${what} debe ser mayor que cero`);
}

export function currencyOf(ctx: PostingContext, account: Account): Currency {
  const currency = account.currency ? ctx.currencies.get(account.currency) : undefined;
  if (!currency) throw new InvalidOperationError(`La cuenta ${account.id} no tiene una moneda conocida`);
  return currency;
}

/** Spot rate to the functional currency, memoised per entry. The functional currency uses the identity rate. */
export function spotRates(ctx: PostingContext): (currencyCode: string) => RateSnapshot {
  const cache = new Map<string, RateSnapshot>();
  return (code) => {
    let snapshot = cache.get(code);
    if (!snapshot) {
      snapshot =
        code === ctx.functional.code
          ? identityRate(ctx.effectiveAt)
          : ctx.resolveRate({ base: code, quote: ctx.functional.code });
      cache.set(code, snapshot);
    }
    return snapshot;
  };
}

/** A rate implied by an exact functional value (executed amounts or lot cost). Origin DERIVED. */
export function impliedRate(
  functionalAmount: Decimal,
  amount: Decimal,
  at: Date,
  source: "EXECUTED" | "LOT_COST" | "EXPLICIT_COST",
): RateSnapshot {
  return {
    rate: roundHalfEven(functionalAmount.dividedBy(amount), IMPLIED_RATE_SCALE),
    source,
    effectiveAt: at,
    origin: "DERIVED",
  };
}

/** A posting with an exact, caller-decided functional amount (used with implied rates). */
export function exactPosting(
  accountId: string,
  currency: Currency,
  amount: Decimal,
  functionalAmount: Decimal,
  rate: RateSnapshot,
): PlannedPosting {
  return { accountId, currency, amount, functionalAmount, rate };
}

/** Ties the lots taken for `posting` to its position in `postings` (the same `posting#<index>` scheme lots use for their source). */
export function consumptionsFor(postings: readonly PlannedPosting[], posting: PlannedPosting, takes: readonly LotTake[]): LotConsumption[] {
  const index = postings.indexOf(posting);
  if (index < 0) throw new Error("consumptionsFor: the posting is not part of the entry");
  return takes.map((t) => ({ ...t, postingRef: "posting#" + index }));
}

/** Runs the R1/R3 checks and assembles the planned entry. */
export function finishEntry(
  ctx: PostingContext,
  postings: PlannedPosting[],
  lotsCreated: Lot[],
  consumptions: LotConsumption[],
  lotsAfter: Lot[],
): PlannedEntry {
  const balanced = balanceEntry(postings, {
    functional: ctx.functional,
    roundingAccountId: ctx.system.rounding,
    accounts: ctx.accounts,
  });
  return { postings: balanced, lotsCreated, consumptions, lotsAfter };
}
