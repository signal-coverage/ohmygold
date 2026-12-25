import { toLocalDateTime } from "@/lib/format";
import type { IncomeExpenseReport } from "../CategoryTable/types";

/** Realized FX is not in the monthly figures, so what it misses does not count. */
export function incompleteMonths({ categories, unvalued }: IncomeExpenseReport): ReadonlySet<string> {
  const ids = new Set(categories.map((c) => c.accountId));
  return new Set(unvalued.filter((line) => ids.has(line.accountId ?? "")).map((line) => toLocalDateTime(line.at).date.slice(0, 7)));
}

/** A row may stand for a category, which is in no list of accounts. */
export function rowNames({ categories }: IncomeExpenseReport): ReadonlyMap<string, string> {
  return new Map(categories.map((c) => [c.accountId, c.name]));
}

export function isEmpty({ categories, realizedFx, complete }: IncomeExpenseReport): boolean {
  return complete && categories.length === 0 && Object.keys(realizedFx.byMonth).length === 0;
}
