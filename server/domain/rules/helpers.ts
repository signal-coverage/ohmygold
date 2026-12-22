import { balanceEntry } from "@/server/domain/ledger/balance-entry";
import type { Account, AccountKind, PlannedPosting } from "@/server/domain/ledger/types";
import type { Lot, LotConsumption } from "@/server/domain/lots/lots";
import { type Decimal, d, roundHalfEven } from "@/server/domain/money/decimal";
import type { Currency, Money } from "@/server/domain/money/money";
import { type RateSnapshot, identityRate } from "@/server/domain/rates/rates";
import { InsufficientBalanceError, InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

const IMPLIED_RATE_SCALE = 18;

export function requireAccount(ctx: PostingContext, accountId: string, kinds: readonly AccountKind[]): Account {
  const account = ctx.accounts.get(accountId);
  if (!account) throw new InvalidOperationError(`Unknown account ${accountId}`);
  if (!kinds.includes(account.kind)) {
    throw new InvalidOperationError(`Account ${accountId} is ${account.kind}; expected ${kinds.join(" or ")}`);
  }
  return account;
}

export function requirePositive(money: Money, what: string): void {
  if (!money.isPositive()) throw new InvalidOperationError(`${what} must be greater than zero`);
}

export function currencyOf(ctx: PostingContext, account: Account): Currency {
  const currency = account.currency ? ctx.currencies.get(account.currency) : undefined;
  if (!currency) throw new InvalidOperationError(`Account ${account.id} has no known currency`);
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

/**
 * Lots are ledger-wide, so a disposal from one account must also fit that account's own native balance.
 * Functional-currency overdrafts are not checked here (a product decision the spec leaves open).
 */
export function assertCanSpend(ctx: PostingContext, accountId: string, qty: Money): void {
  if (qty.currency.code === ctx.functional.code) return;
  const available = ctx.balances.get(accountId) ?? d("0");
  if (available.lessThan(qty.amount)) throw new InsufficientBalanceError(accountId, qty.amount, available);
}
