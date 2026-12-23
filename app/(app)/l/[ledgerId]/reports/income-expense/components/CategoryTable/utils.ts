import type { FigureRow, IncomeExpenseReport } from "./types";

export function figureRows({ categories, months, totals, realizedFx, unvalued }: IncomeExpenseReport): FigureRow[] {
  const missing = new Set(unvalued.map((line) => line.accountId));
  const known = new Set<string | undefined>(categories.map((c) => c.accountId));

  const rowsOf = (kind: "INCOME" | "EXPENSE"): FigureRow[] =>
    categories
      .filter((c) => c.kind === kind)
      .map((c) => ({ id: c.accountId, name: c.name, byMonth: c.byMonth, total: c.total, isTotal: false, isIncomplete: missing.has(c.accountId) }));
  const income = rowsOf("INCOME");
  const expense = rowsOf("EXPENSE");
  const missesAny = (rows: readonly FigureRow[]) => rows.some((row) => row.isIncomplete);
  const totalOf = (id: "income" | "expense" | "net", name: string, rows: readonly FigureRow[]): FigureRow => ({
    id,
    name,
    byMonth: Object.fromEntries(months.map((m) => [m.month, m[id]])),
    total: totals[id],
    isTotal: true,
    isIncomplete: missesAny(rows),
    ...(id === "net" && { signDisplay: "always" }),
  });

  return [
    ...income,
    totalOf("income", "Total de ingresos", income),
    ...expense,
    totalOf("expense", "Total de gastos", expense),
    totalOf("net", "Neto, antes de la diferencia de cambio realizada", [...income, ...expense]),
    {
      id: "realized-fx",
      name: "Diferencia de cambio realizada",
      byMonth: realizedFx.byMonth,
      total: realizedFx.total,
      isTotal: false,
      // The API lists every category it met, so an account it does not list is one of realized FX.
      isIncomplete: [...missing].some((id) => !known.has(id)),
      signDisplay: "always",
    },
  ];
}
