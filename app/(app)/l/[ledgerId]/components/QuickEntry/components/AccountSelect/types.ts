import type { Account } from "@/lib/accounts/types";

export interface AccountSelectProps {
  label: string;
  offered: readonly Account[];
  value: string | null;
  errorMessage?: string;
  onChange: (id: string) => void;
}
