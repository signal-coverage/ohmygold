import type { CurrentLedger, LedgerOverview } from "./types";

const ARCHIVED_REASON = "This ledger is archived, so it can only be read.";
const VIEWER_REASON = "You are a viewer of this ledger, so you cannot change it.";

export function toCurrentLedger(overview: LedgerOverview): CurrentLedger {
  const { ledger, role, displayCurrency, currencies } = overview;
  const isArchived = ledger.status === "ARCHIVED";
  const readOnlyReason = isArchived ? ARCHIVED_REASON : role === "VIEWER" ? VIEWER_REASON : undefined;
  return {
    ledgerId: ledger.id,
    role,
    ledger,
    displayCurrency,
    currencies,
    isArchived,
    canWrite: readOnlyReason === undefined,
    ...(readOnlyReason !== undefined && { readOnlyReason }),
  };
}
