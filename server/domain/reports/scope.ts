import type { PostedEntry } from "@/server/domain/ledger/types";
import type { ExchangeRate } from "@/server/domain/rates/rates";

export interface ReportScope {
  /** Entries dated after it are future and stay out of "current" figures (R17). */
  asOf: Date;
  /** R18: reproduce what the ledger said at that recording time. */
  recordedUpTo?: Date;
}

/**
 * The entries a report may see. `recordedAt` maps an operation id to when it was recorded; with `recordedUpTo`, an entry
 * whose operation was recorded later (or is unknown) is left out, so a later reversal does not rewrite an earlier report.
 */
export function visibleEntries(entries: readonly PostedEntry[], recordedAt: ReadonlyMap<string, Date>, scope: ReportScope): PostedEntry[] {
  return entries.filter((e) => {
    if (e.effectiveAt.getTime() > scope.asOf.getTime()) return false;
    if (scope.recordedUpTo === undefined) return true;
    const at = recordedAt.get(e.operationId);
    return at !== undefined && at.getTime() <= scope.recordedUpTo.getTime();
  });
}

/** Rates known by the recorded cut-off; superseded originals stay visible when their correction came later. */
export function visibleRates(rates: readonly ExchangeRate[], recordedUpTo?: Date): ExchangeRate[] {
  return recordedUpTo === undefined ? [...rates] : rates.filter((r) => r.createdAt.getTime() <= recordedUpTo.getTime());
}
