import type { CategoryType } from "@/server/application/categories/consts";

export const TYPE_TABS: readonly { type: CategoryType; label: string }[] = [
  { type: "EXPENSE", label: "Gastos" },
  { type: "INCOME", label: "Ingresos" },
  { type: "TRANSFER", label: "Transferencias" },
  { type: "CONVERSION", label: "Conversiones" },
];
