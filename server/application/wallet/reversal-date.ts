import type { LedgerRecord } from "@/server/application/ports";
import { dateOf, type PostedEntry } from "@/server/domain";

const isLocked = (ledger: LedgerRecord, at: Date) => ledger.lockedThrough !== undefined && dateOf(at) <= ledger.lockedThrough;

/**
 * The entry's own date, so that its reversal cancels it where it was counted. Undefined when that date is in a locked
 * period, which means the reversal is dated "now".
 */
export function reversalDateFor(ledger: LedgerRecord, entry: PostedEntry): Date | undefined {
  return isLocked(ledger, entry.effectiveAt) ? undefined : entry.effectiveAt;
}

/**
 * R12: in a correction, the reversal of a locked entry takes the replacement's instant, never later than `now`, so the open
 * period moves by the difference alone. A replacement that is itself dated in a locked period is left to be refused: the
 * answer is then `reversalDateFor`'s.
 */
export function correctionReversalDateFor(ledger: LedgerRecord, entry: PostedEntry, correction: { replacementAt: Date; now: Date }): Date | undefined {
  const { replacementAt, now } = correction;
  const own = reversalDateFor(ledger, entry);
  if (own !== undefined || isLocked(ledger, replacementAt)) return own;
  return replacementAt < now ? replacementAt : now;
}
