import type { OperationFieldsProps } from "../../types";

export interface MissingRateProps extends OperationFieldsProps {
  rate: {
    base: string;
    /** The page to add it on, for the instant it is needed at. */
    addPath: (at?: string) => string;
  };
}
