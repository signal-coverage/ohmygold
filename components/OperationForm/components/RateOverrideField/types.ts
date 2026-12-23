import type { OperationFieldsProps } from "../../types";

export interface RateOverrideFieldProps extends OperationFieldsProps {
  /** The foreign currency being valued. */
  base: string;
}
