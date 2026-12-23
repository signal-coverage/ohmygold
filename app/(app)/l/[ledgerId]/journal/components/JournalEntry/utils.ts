import { OPERATION_LABELS } from "@/components/OperationForm";

/** The id of an operation's row. */
export function anchorOf(operationId: string): string {
  return `operation-${operationId}`;
}

export function typeLabel(type: string): string {
  const labels: Readonly<Record<string, string>> = { ...OPERATION_LABELS, REVERSAL: "Reversal" };
  return labels[type] ?? type;
}
