"use client";

import { QueryState } from "@/components/QueryState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StarterFailed } from "./components/StarterFailed";
import { useOpenFirstLedger } from "./hooks";

/** The way in: someone's first ledger, or a wallet prepared for whoever has none. */
export function HomeRedirect() {
  const { ledgers, starter } = useOpenFirstLedger();
  return (
    <QueryState query={ledgers} loadingLabel="Abriendo su libro" errorTitle="No se pudieron cargar sus libros">
      {() => (starter.error ? <StarterFailed error={starter.error} onRetry={() => starter.mutate()} /> : <Skeleton label="Abriendo su libro" lines={4} />)}
    </QueryState>
  );
}
