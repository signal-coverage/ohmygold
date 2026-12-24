import type { SelectOption } from "@/components/ui/Select";

/** Where money is or is owed. The ledger brings every other account it needs, and what money was for is a category. */
export const KIND_OPTIONS = [
  { value: "ASSET", label: "Activo" },
  { value: "LIABILITY", label: "Pasivo" },
] as const satisfies readonly SelectOption[];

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
