import type { WorkbookPreview } from "@/lib/workbook/types";

export const COUNTS: readonly { label: string; of: keyof WorkbookPreview["summary"] }[] = [
  { label: "Cuentas y categorías", of: "accounts" },
  { label: "Operaciones", of: "operations" },
  { label: "Anulaciones", of: "reversals" },
  { label: "Tipos de cambio", of: "rates" },
];
