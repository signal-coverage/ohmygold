import type { ReactNode } from "react";
import type { OperationType } from "@/components/OperationForm";

export interface OperationTypePickerProps {
  type: OperationType;
  onChange: (type: OperationType) => void;
  /** The form of the chosen type. */
  children: ReactNode;
}
