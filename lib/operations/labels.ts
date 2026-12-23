import type { OperationType } from "@/components/OperationForm";

export const OPERATION_LABELS: Readonly<Record<OperationType, string>> = {
  EXPENSE: "Expense",
  INCOME: "Income",
  TRANSFER: "Transfer",
  CONVERSION: "Conversion",
  OPENING_BALANCE: "Opening balance",
  ADJUSTMENT: "Adjustment",
};

/** The type of anything in the journal, reversals included. */
export function typeLabel(type: string): string {
  const labels: Readonly<Record<string, string>> = { ...OPERATION_LABELS, REVERSAL: "Reversal" };
  return labels[type] ?? type;
}
