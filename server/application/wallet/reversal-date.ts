import type { LedgerRecord, LedgerTx } from "@/server/application/ports";
import { dateOf, type PostedEntry } from "@/server/domain";

/** The one thing of a transaction asked here, so that a caller with many entries can answer it once per account. */
export interface LotActivity {
  lots: Pick<LedgerTx["lots"], "lastActivity">;
}

/**
 * The entry's own date when its reversal may carry it, so that the movement can be entered again with that date.
 * Otherwise undefined, which means the reversal is dated "now": the date is in a locked period, or the dollars (any
 * currency but the functional one) of an account it touched have moved since.
 */
export async function reversalDateFor(tx: LotActivity, ledger: LedgerRecord, entry: PostedEntry): Promise<Date | undefined> {
  if (ledger.lockedThrough !== undefined && dateOf(entry.effectiveAt) <= ledger.lockedThrough) return undefined;
  for (const { accountId, currency } of entry.postings) {
    if (currency.code === ledger.functional.code) continue;
    const latest = await tx.lots.lastActivity(accountId, currency.code);
    if (latest && latest.getTime() > entry.effectiveAt.getTime()) return undefined;
  }
  return entry.effectiveAt;
}
