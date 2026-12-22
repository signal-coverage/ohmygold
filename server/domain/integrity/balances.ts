import { type Decimal, d } from "@/server/domain/money/decimal";
import type { PostedEntry } from "@/server/domain/ledger/types";

/** Native and functional balance per account, derived by summing every posting (originals and reversals alike, R10). */
export function computeBalances(entries: readonly PostedEntry[]): Map<string, { native: Decimal; functional: Decimal }> {
  const balances = new Map<string, { native: Decimal; functional: Decimal }>();
  for (const entry of entries) {
    for (const posting of entry.postings) {
      const current = balances.get(posting.accountId) ?? { native: d("0"), functional: d("0") };
      balances.set(posting.accountId, {
        native: current.native.plus(posting.amount),
        functional: current.functional.plus(posting.functionalAmount),
      });
    }
  }
  return balances;
}
