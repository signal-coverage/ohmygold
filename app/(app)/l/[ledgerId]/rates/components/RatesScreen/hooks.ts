import { useRouter, useSearchParams } from "next/navigation";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import { useDialog } from "@/lib/ui/dialog";
import type { RateStart } from "./types";
import { linkedStart } from "./utils";

export function useRatesScreen() {
  const { ledgerId, currencies, readOnlyReason } = useCurrentLedger();
  const router = useRouter();
  const query = useSearchParams();
  const rates = trpc.rate.list.useQuery({ ledgerId });
  const dialog = useDialog<RateStart>();
  const linked = readOnlyReason === undefined ? linkedStart(query, currencies) : undefined;

  return {
    rates,
    readOnlyReason,
    start: dialog.subject ?? linked,
    open: dialog.open,
    close() {
      dialog.close();
      // Otherwise the link would open the form again.
      if (linked !== undefined) router.replace(ledgerPath(ledgerId, "/rates"));
    },
  };
}
