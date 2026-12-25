import type { CategoryType } from "@/server/application/categories/consts";

export const EMPTY_TEXTS: Readonly<Record<CategoryType, string>> = {
  EXPENSE: "Todavía no hay categorías de gastos.",
  INCOME: "Todavía no hay categorías de ingresos.",
  TRANSFER: "Todavía no hay categorías de transferencias.",
  CONVERSION: "Todavía no hay categorías de conversiones.",
};
