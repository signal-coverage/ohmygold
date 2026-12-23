import { useState } from "react";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { useDialog } from "@/lib/ui/dialog";

export function useAccountsScreen() {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const [showClosed, setShowClosed] = useState(false);
  const creation = useDialog<true>();
  return { accounts, readOnlyReason, showClosed, setShowClosed, creation };
}
