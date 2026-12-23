import type { SelectOption } from "@/components/ui/Select";

/** No equity: only the opening balances use it, and the ledger brings that account with it. */
export const KIND_OPTIONS = [
  { value: "ASSET", label: "Activo" },
  { value: "LIABILITY", label: "Pasivo" },
  { value: "INCOME", label: "Categoría de ingreso" },
  { value: "EXPENSE", label: "Categoría de gasto" },
] as const satisfies readonly SelectOption[];

export const CATEGORY_SUBTYPE = "CUSTOM";

export const SUBTYPE_OPTIONS: readonly SelectOption[] = [
  { value: "BANK", label: "Banco" },
  { value: "CASH", label: "Efectivo" },
  { value: "WALLET", label: "Billetera" },
  { value: "EXCHANGE", label: "Exchange" },
  { value: "CRYPTO_WALLET", label: "Billetera cripto" },
  { value: "INVESTMENT", label: "Inversión" },
  { value: "RECEIVABLE", label: "A cobrar" },
  { value: "PAYABLE", label: "A pagar" },
  { value: "CUSTOM", label: "Otro" },
];

export const NO_PARENT: SelectOption = { value: "none", label: "Ninguna" };
