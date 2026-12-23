import { addDays, nowIn } from "@/lib/format";
import { ownerOnlyReason } from "@/lib/ledger/access";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useDialog } from "@/lib/ui/dialog";

export function usePeriodLock() {
  const current = useCurrentLedger();
  const { lockedThrough, timezone } = current.ledger;
  const lastEndedDay = addDays(nowIn(timezone).date, -1);
  return {
    lockedThrough,
    lastEndedDay,
    canAdvance: lockedThrough === undefined || lockedThrough < lastEndedDay,
    reopenReason: ownerOnlyReason(current, "reopen a period"),
    /** They can write, so nothing else on the page says why this is off. */
    isOwnerMissing: current.canWrite && current.role !== "OWNER",
    /** About the day the lock is at. */
    reopening: useDialog<string>(),
  };
}
