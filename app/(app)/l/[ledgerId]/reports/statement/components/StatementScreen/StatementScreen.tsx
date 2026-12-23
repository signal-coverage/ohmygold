"use client";

import { QueryState } from "@/components/QueryState";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { StatementReport } from "../StatementReport";

export function StatementScreen() {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  return (
    <QueryState query={accounts} loadingLabel="Loading accounts" errorTitle="The accounts could not be loaded">
      {(list) => <StatementReport accounts={list} />}
    </QueryState>
  );
}
