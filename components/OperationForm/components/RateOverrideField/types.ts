import type { OperationFieldsProps } from "../../types";

export interface RateOverrideFieldProps extends OperationFieldsProps {
  /** The foreign currency being valued. */
  base: string;
  /** A relabel records no rate, so no reason for it is asked. */
  isRelabel: boolean;
}
