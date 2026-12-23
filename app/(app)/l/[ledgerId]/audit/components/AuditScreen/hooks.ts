import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";

export function useAuditScreen() {
  const { ledgerId } = useCurrentLedger();
  return {
    // It reads the whole ledger, so it runs when asked, not on every visit.
    check: trpc.audit.integrityCheck.useQuery({ ledgerId }, { enabled: false }),
    // Only for their names.
    accounts: trpc.account.list.useQuery({ ledgerId }).data ?? [],
  };
}
