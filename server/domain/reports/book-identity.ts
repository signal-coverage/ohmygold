import { type Decimal, d } from "@/server/domain/money/decimal";
import type { AccountKind, PostedEntry } from "@/server/domain/ledger/types";

/** The least an account must say for the identity: the application's account info and the domain `Account` both fit. */
export interface IdentityAccount {
  id: string;
  kind: AccountKind;
  isSystem: boolean;
  systemKey?: string;
}

export interface BookIdentity {
  /** Functional balances of the non-system ASSET and LIABILITY accounts. */
  book: Decimal;
  income: Decimal;
  expenses: Decimal;
  /** Realized FX gain positive, loss negative. Zero when the accounts carry no `systemKey` (then it sits in income and expenses). */
  realizedFx: Decimal;
  /** EQUITY accounts plus the functional residue of system ASSET and LIABILITY accounts (FX clearing). Credits positive. */
  equityAndOpening: Decimal;
}

const FX_KEYS = new Set(["REALIZED_FX_GAIN", "REALIZED_FX_LOSS"]);

/**
 * Splits the functional postings of `entries` by the side of the equation they land on. Every entry balances in functional
 * terms, so `book = income - expenses + realizedFx + equityAndOpening` must hold exactly (decision 6); a break means an
 * entry is unbalanced or a posting points at an account outside the ledger.
 */
export function bookIdentity(entries: readonly PostedEntry[], accounts: readonly IdentityAccount[]): BookIdentity {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let book = d("0");
  let income = d("0");
  let expenses = d("0");
  let realizedFx = d("0");
  let equity = d("0");

  for (const entry of entries) {
    for (const p of entry.postings) {
      const account = byId.get(p.accountId);
      if (account === undefined) continue;
      const f = p.functionalAmount;
      const isFx = account.systemKey !== undefined && FX_KEYS.has(account.systemKey);
      if ((account.kind === "ASSET" || account.kind === "LIABILITY") && !account.isSystem) book = book.plus(f);
      else if (account.kind === "INCOME" || account.kind === "EXPENSE") {
        if (isFx) realizedFx = realizedFx.minus(f);
        else if (account.kind === "INCOME") income = income.minus(f);
        else expenses = expenses.plus(f);
      } else equity = equity.minus(f);
    }
  }
  return { book, income, expenses, realizedFx, equityAndOpening: equity };
}

export const bookIdentityHolds = (i: BookIdentity): boolean => i.book.equals(i.income.minus(i.expenses).plus(i.realizedFx).plus(i.equityAndOpening));
