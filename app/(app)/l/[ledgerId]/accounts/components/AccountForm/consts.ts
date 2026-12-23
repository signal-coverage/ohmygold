import type { SelectOption } from "@/components/ui/Select";

/** No equity: only the opening balances use it, and the ledger brings that account with it. */
export const KIND_OPTIONS = [
  { value: "ASSET", label: "Asset" },
  { value: "LIABILITY", label: "Liability" },
  { value: "INCOME", label: "Income category" },
  { value: "EXPENSE", label: "Expense category" },
] as const satisfies readonly SelectOption[];

export const CATEGORY_SUBTYPE = "CUSTOM";

export const SUBTYPE_OPTIONS: readonly SelectOption[] = [
  { value: "BANK", label: "Bank" },
  { value: "CASH", label: "Cash" },
  { value: "WALLET", label: "Wallet" },
  { value: "EXCHANGE", label: "Exchange" },
  { value: "CRYPTO_WALLET", label: "Crypto wallet" },
  { value: "INVESTMENT", label: "Investment" },
  { value: "RECEIVABLE", label: "Receivable" },
  { value: "PAYABLE", label: "Payable" },
  { value: "CUSTOM", label: "Other" },
];

export const NO_PARENT: SelectOption = { value: "none", label: "None" };
