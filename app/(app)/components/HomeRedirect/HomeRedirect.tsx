"use client";

import { QueryState } from "@/components/QueryState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useOpenFirstLedger } from "./hooks";

/** The way in: someone's first ledger, or the form to create it. */
export function HomeRedirect() {
  const ledgers = useOpenFirstLedger();
  return (
    <QueryState query={ledgers} loadingLabel="Opening your ledger" errorTitle="Your ledgers could not be loaded">
      {() => <Skeleton label="Opening your ledger" lines={4} />}
    </QueryState>
  );
}
