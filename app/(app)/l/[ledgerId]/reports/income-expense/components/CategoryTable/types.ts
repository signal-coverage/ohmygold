import type { RouterOutputs } from "@/lib/trpc/client";

export type IncomeExpenseReport = RouterOutputs["report"]["incomeExpense"];

export interface CategoryTableProps {
  report: IncomeExpenseReport;
}

/** A line of the table: a category, a total or realized FX. */
export interface FigureRow {
  id: string;
  name: string;
  /** By `YYYY-MM`. A month without an entry had no activity, or none that could be valued. */
  byMonth: Readonly<Record<string, string | undefined>>;
  total: string;
  isTotal: boolean;
  isIncomplete: boolean;
  signDisplay?: "always";
}
