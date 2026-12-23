import type { Scaled } from "@/lib/forms/checker";
import type { IntegrityCheck } from "@/lib/integrity/findings";

export interface IntegrityResultProps {
  /** The last check of the whole ledger. */
  check: {
    data: IntegrityCheck | undefined;
    /** When `data` was read, in milliseconds. */
    dataUpdatedAt: number;
    error: unknown;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
  account: { id: string; label: string };
  currency: Scaled;
}
