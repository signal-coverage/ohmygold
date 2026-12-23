import type { Account } from "@/lib/accounts/types";
import type { RouterOutputs } from "@/lib/trpc/client";

export type BalanceLine = RouterOutputs["report"]["balances"]["lines"][number];

export interface BalancesTableProps {
  lines: readonly BalanceLine[];
  accounts: readonly Account[];
}

export interface BalanceRow extends BalanceLine {
  currency: string;
  /** The account's name with its parents. */
  label: string;
}
