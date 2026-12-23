import type { AccountKind } from "@/lib/accounts/types";

export const KIND_HEADINGS: Readonly<Record<AccountKind, string>> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  INCOME: "Income categories",
  EXPENSE: "Expense categories",
  EQUITY: "Equity",
};
