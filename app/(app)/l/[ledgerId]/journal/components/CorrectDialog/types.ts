import type { QueryStateProps } from "@/components/QueryState";
import type { OperationType, OperationValues } from "@/components/OperationForm";
import type { Account } from "@/lib/accounts/types";
import type { JournalItem } from "../JournalScreen/types";

export interface CorrectDialogProps {
  /** The operation to correct; undefined while the dialog is closed. */
  item: JournalItem | undefined;
  accounts: QueryStateProps<Account[]>["query"];
  onClose: () => void;
}

export interface OriginalOperation {
  type: OperationType;
  values: Partial<OperationValues>;
}
