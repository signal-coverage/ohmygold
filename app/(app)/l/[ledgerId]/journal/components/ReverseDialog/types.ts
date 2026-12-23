import type { JournalItem } from "../JournalScreen/types";

export interface ReverseDialogProps {
  /** The operation to reverse; undefined while the dialog is closed. */
  item: JournalItem | undefined;
  onClose: () => void;
}
