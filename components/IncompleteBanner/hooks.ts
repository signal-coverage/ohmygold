import { useState } from "react";
import { accountLabel } from "@/lib/accounts/options";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";

export function useIncompleteBanner(names?: ReadonlyMap<string, string>) {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const [isExpanded, setExpanded] = useState(false);

  /** A line without an account is the revaluation of all holdings. */
  function nameOf(accountId: string | undefined): string {
    if (accountId === undefined) return "La variación del valor de sus tenencias";
    const list = accounts.data ?? [];
    const account = list.find((a) => a.id === accountId);
    return account === undefined ? (names?.get(accountId) ?? "Una cuenta") : accountLabel(account, list);
  }

  return { nameOf, isExpanded, expand: () => setExpanded(true) };
}
