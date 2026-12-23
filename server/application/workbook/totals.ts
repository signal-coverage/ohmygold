import { d, type Decimal, type PostedEntry } from "@/server/domain";

export interface AccountTotal {
  accountId: string;
  currency: string;
  /** Debit positive. */
  native: Decimal;
  functional: Decimal;
}

/** What every account holds per currency, by account in order of first use, then by currency code. */
export function accountTotals(entries: readonly PostedEntry[]): AccountTotal[] {
  const totals = new Map<string, Map<string, AccountTotal>>();
  for (const { accountId, currency, amount, functionalAmount } of entries.flatMap((e) => e.postings)) {
    const byCurrency = totals.get(accountId) ?? new Map<string, AccountTotal>();
    totals.set(accountId, byCurrency);
    const sum = byCurrency.get(currency.code) ?? { accountId, currency: currency.code, native: d("0"), functional: d("0") };
    byCurrency.set(currency.code, { ...sum, native: sum.native.plus(amount), functional: sum.functional.plus(functionalAmount) });
  }
  return [...totals.values()].flatMap((byCurrency) => [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1)));
}
