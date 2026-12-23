import { usePathname, useRouter } from "next/navigation";
import { useLedgerIdParam } from "@/lib/ledger/currentLedger";
import { switchLedgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";

/** Stale, but not refetched now: the pages still on screen belong to the ledger being left. */
const MARK_STALE = { refetchType: "none" } as const;

export function useSwitchLedger(): { ledgerId: string | undefined; switchTo: (next: string) => void } {
  const ledgerId = useLedgerIdParam();
  const pathname = usePathname();
  const router = useRouter();
  const utils = trpc.useUtils();

  function switchTo(next: string) {
    if (next === ledgerId) return;
    // Everything keyed by a ledger. `ledger.list` and `ledger.systemCurrencies` belong to the user and stay fresh.
    for (const scoped of [utils.ledger.overview, utils.account, utils.rate, utils.operation, utils.report, utils.audit]) {
      void scoped.invalidate(undefined, MARK_STALE);
    }
    router.push(switchLedgerPath(pathname, next));
  }

  return { ledgerId, switchTo };
}
