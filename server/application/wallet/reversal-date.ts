import type { LedgerRecord } from "@/server/application/ports";
import { dateOf, type PostedEntry } from "@/server/domain";

/**
 * The entry's own date, so that its reversal cancels it where it was counted. Undefined when that date is in a locked
 * period, which means the reversal is dated "now".
 */
export function reversalDateFor(ledger: LedgerRecord, entry: PostedEntry): Date | undefined {
  const isLocked = ledger.lockedThrough !== undefined && dateOf(entry.effectiveAt) <= ledger.lockedThrough;
  return isLocked ? undefined : entry.effectiveAt;
}
