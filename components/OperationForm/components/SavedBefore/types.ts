import type { OperationFieldsProps } from "../../types";

export interface SavedBeforeProps extends Pick<OperationFieldsProps, "form"> {
  journalPath: string;
  /** Whether it makes sense to record it again: a correction happens once. */
  canRepeat: boolean;
}
