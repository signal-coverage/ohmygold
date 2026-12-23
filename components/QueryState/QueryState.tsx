"use client";

import { ErrorState } from "@/components/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { submitErrorMessage } from "@/lib/forms/errors";
import { isAccessLost } from "@/lib/trpc/errors";
import type { QueryStateProps } from "./types";

/** Renders `children` with a query's data, and its loading and error states until there is some. */
export function QueryState<Data>({ query, loadingLabel, errorTitle, children }: QueryStateProps<Data>) {
  // A failed background refresh keeps what is already on screen, unless it says the reader may not see it any more.
  if (query.data !== undefined && !isAccessLost(query.error)) return children(query.data);
  if (query.error === null) return <Skeleton label={loadingLabel} lines={4} />;
  return <ErrorState title={errorTitle} message={submitErrorMessage(query.error)} onRetry={() => void query.refetch()} isRetrying={query.isFetching} />;
}
