"use client";

import { QueryState } from "@/components/QueryState";
import { trpc } from "@/lib/trpc/client";
import { LedgerFields } from "./components/LedgerFields";

export function LedgerForm() {
  const currencies = trpc.ledger.systemCurrencies.useQuery();
  return (
    <QueryState query={currencies} loadingLabel="Loading currencies" errorTitle="The currencies could not be loaded">
      {(list) => <LedgerFields currencies={list} />}
    </QueryState>
  );
}
