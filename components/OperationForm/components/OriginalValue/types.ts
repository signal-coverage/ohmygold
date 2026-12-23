import type { OperationFieldsProps } from "../../types";

export interface OriginalValueProps extends OperationFieldsProps {
  /** In the ledger's own currency. */
  value: string;
}
