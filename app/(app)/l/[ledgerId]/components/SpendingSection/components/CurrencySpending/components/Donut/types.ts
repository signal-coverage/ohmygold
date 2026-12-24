import type { CategorySpending } from "@/lib/wallet/types";

export interface DonutArc {
  /** How much of the ring it covers. */
  length: number;
  /** Where along the ring it starts. */
  offset: number;
}

export interface DonutProps {
  categories: readonly CategorySpending[];
}
