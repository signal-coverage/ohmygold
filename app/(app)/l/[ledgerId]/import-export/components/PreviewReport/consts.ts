import type { WorkbookPreview } from "@/lib/workbook/types";

export const COUNTS: readonly { label: string; of: keyof WorkbookPreview["summary"] }[] = [
  { label: "Accounts and categories", of: "accounts" },
  { label: "Operations", of: "operations" },
  { label: "Reversals", of: "reversals" },
  { label: "Exchange rates", of: "rates" },
];
