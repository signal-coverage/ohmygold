import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";

export function useDashboard() {
  const { ledgerId } = useCurrentLedger();
  return {
    balances: trpc.report.balances.useQuery({ ledgerId }),
    netWorth: trpc.report.netWorth.useQuery({ ledgerId }),
    accounts: trpc.account.list.useQuery({ ledgerId }),
  };
}
