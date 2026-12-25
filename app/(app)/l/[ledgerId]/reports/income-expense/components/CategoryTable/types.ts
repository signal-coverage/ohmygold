import type { RouterOutputs } from "@/lib/trpc/client";

export type CategoryTableProps = RouterOutputs["report"]["incomeExpense"]["currencies"][number];

/** A line of the table: a category, a total or the unreconciled difference. */
export interface FigureRow {
  id: string;
  name: string;
  /** By `YYYY-MM`. A month without an entry had no activity. */
  byMonth: Readonly<Record<string, string | undefined>>;
  total: string;
  isTotal: boolean;
  signDisplay?: "always";
}
