import type { Account } from "@/lib/accounts/types";

export interface AccountSelectProps {
  label: string;
  offered: readonly Account[];
  /** Said instead of the select while nothing is offered. Leave it out to keep the empty select. */
  emptyText?: string;
  value: string | null;
  errorMessage?: string;
  onChange: (id: string) => void;
}
