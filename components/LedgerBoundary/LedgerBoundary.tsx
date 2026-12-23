"use client";

import { ErrorState } from "@/components/ErrorState";
import { Alert } from "@/components/ui/Alert";
import { Skeleton } from "@/components/ui/Skeleton";
import { CurrentLedgerContext } from "@/lib/ledger/currentLedger";
import { useLedgerState } from "./hooks";
import { STACK } from "./styles";
import type { LedgerBoundaryProps } from "./types";

/** Loads the ledger of the URL and renders its pages only once it is known, so none of them handles "no ledger". */
export function LedgerBoundary({ ledgerId, children }: LedgerBoundaryProps) {
  const state = useLedgerState(ledgerId);
  if (state.status === "loading") return <Skeleton label="Loading ledger" lines={4} />;
  if (state.status === "failed") {
    return <ErrorState title="The ledger could not be opened" message={state.message} onRetry={state.retry} isRetrying={state.isRetrying} />;
  }
  return (
    <CurrentLedgerContext key={state.current.ledgerId} value={state.current}>
      <div className={STACK}>
        {state.current.isArchived && (
          <Alert tone="info" title="This ledger is archived">
            You can read everything in it, but nothing can be added or changed.
          </Alert>
        )}
        {children}
      </div>
    </CurrentLedgerContext>
  );
}
