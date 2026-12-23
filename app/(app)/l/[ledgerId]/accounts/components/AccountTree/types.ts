import type { Account } from "@/lib/accounts/types";

export interface AccountTreeProps {
  accounts: readonly Account[];
  showClosed: boolean;
}
