"use client";

import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { submitErrorMessage } from "@/lib/forms/errors";
import type { QueryStateProps } from "./types";

/** Renders `children` with a query's data, and its loading and error states until there is some. */
export function QueryState<Data>({ query, loadingLabel, errorTitle, children }: QueryStateProps<Data>) {
  // A failed background refresh keeps what is already on screen.
  if (query.data !== undefined) return children(query.data);
  if (query.error === null) return <Skeleton label={loadingLabel} lines={4} />;
  return <ErrorState title={errorTitle} message={submitErrorMessage(query.error)} onRetry={() => void query.refetch()} isRetrying={query.isFetching} />;
}
