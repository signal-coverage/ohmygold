"use client";

import { QueryState } from "@/components/QueryState";
import { trpc } from "@/lib/trpc/client";
import { LedgerFields } from "./components/LedgerFields";

export function LedgerForm() {
  const currencies = trpc.ledger.systemCurrencies.useQuery();
  return (
    <QueryState query={currencies} loadingLabel="Cargando monedas" errorTitle="No se pudieron cargar las monedas">
      {(list) => <LedgerFields currencies={list} />}
    </QueryState>
  );
}
