import type { OperationType } from "@/components/OperationForm";

export const OPERATION_LABELS: Readonly<Record<OperationType, string>> = {
  EXPENSE: "Gasto",
  INCOME: "Ingreso",
  TRANSFER: "Transferencia",
  CONVERSION: "Conversión",
  OPENING_BALANCE: "Saldo inicial",
  ADJUSTMENT: "Ajuste",
};

/** The type of anything in the journal, reversals included. */
export function typeLabel(type: string): string {
  const labels: Readonly<Record<string, string>> = { ...OPERATION_LABELS, REVERSAL: "Anulación" };
  return labels[type] ?? type;
}
