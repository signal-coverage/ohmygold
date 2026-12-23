"use client";

import { QueryState } from "@/components/QueryState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useOpenFirstLedger } from "./hooks";

/** The way in: someone's first ledger, or the form to create it. */
export function HomeRedirect() {
  const ledgers = useOpenFirstLedger();
  return (
    <QueryState query={ledgers} loadingLabel="Abriendo su libro" errorTitle="No se pudieron cargar sus libros">
      {() => <Skeleton label="Abriendo su libro" lines={4} />}
    </QueryState>
  );
}
