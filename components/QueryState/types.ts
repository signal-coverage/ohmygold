import type { ReactNode } from "react";

export interface QueryStateProps<Data> {
  query: {
    data: Data | undefined;
    error: { message: string } | null;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
  /** What is loading, for screen readers. */
  loadingLabel: string;
  errorTitle: string;
  children: (data: Data) => ReactNode;
}
