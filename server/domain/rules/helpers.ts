import { balanceEntry } from "@/server/domain/ledger/balance-entry";
import type { Account, AccountKind, PlannedPosting } from "@/server/domain/ledger/types";
import type { Currency, Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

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

/**
 * One posting of `money`, signed: debits positive, credits negative. Transitional until postings stop carrying a value
 * and a rate: the value is the amount itself, at rate 1.
 */
export function posting(ctx: PostingContext, accountId: string, money: Money): PlannedPosting {
  const { currency, amount } = money;
  return { accountId, currency, amount, functionalAmount: amount, rate: identityRate(ctx.effectiveAt) };
}

/** Runs the R1/R3 checks and assembles the planned entry. */
export function finishEntry(ctx: PostingContext, postings: readonly PlannedPosting[]): PlannedEntry {
  return { postings: balanceEntry(postings, ctx.accounts) };
}
