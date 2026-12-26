import type { CategoryTableProps, FigureRow } from "./types";

export function figureRows({ categories, months, totals, unreconciled }: CategoryTableProps): FigureRow[] {
  const rowsOf = (kind: "INCOME" | "EXPENSE"): FigureRow[] =>
    categories.filter((c) => c.kind === kind).map((c) => ({ id: c.accountId, name: c.name, byMonth: c.byMonth, total: c.total, isTotal: false }));
  const totalOf = (id: "income" | "expense" | "net", name: string): FigureRow => ({
    id,
    name,
    byMonth: Object.fromEntries(months.map((m) => [m.month, m[id]])),
    total: totals[id],
    isTotal: true,
    ...(id === "net" && { signDisplay: "always" }),
  });
  // Only when there was an adjustment, even one that was annulled.
  const apart: FigureRow[] =
    Object.keys(unreconciled.byMonth).length === 0
      ? []
      : [{ id: "unreconciled", name: "Diferencia sin conciliar", ...unreconciled, isTotal: false, signDisplay: "always" }];

  return [...rowsOf("INCOME"), totalOf("income", "Total de ingresos"), ...rowsOf("EXPENSE"), totalOf("expense", "Total de gastos"), totalOf("net", "Neto"), ...apart];
}
