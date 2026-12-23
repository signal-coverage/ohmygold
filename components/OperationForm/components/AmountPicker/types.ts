import type { Scaled } from "@/lib/forms/checker";
import type { OperationFieldsProps } from "../../types";

export interface AmountPickerProps extends Pick<OperationFieldsProps, "form"> {
  field: "amount" | "toAmount" | "executed" | "feeAmount" | "cost";
  label: string;
  /** Undefined until its account is chosen. */
  currency: Scaled | undefined;
  description?: string;
  isOptional?: boolean;
}
