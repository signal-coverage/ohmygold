import { type Decimal, d } from "@/server/domain/money/decimal";
import type { PostedEntry } from "@/server/domain/ledger/types";

/** Balance per account, derived by summing every posting (originals and reversals alike, R10). */
export function computeBalances(entries: readonly PostedEntry[]): Map<string, { native: Decimal }> {
  const balances = new Map<string, { native: Decimal }>();
  for (const entry of entries) {
    for (const posting of entry.postings) {
      const native = balances.get(posting.accountId)?.native ?? d("0");
      balances.set(posting.accountId, { native: native.plus(posting.amount) });
    }
  }
  return balances;
}
