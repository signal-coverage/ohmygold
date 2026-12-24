import type { Category } from "../../types";

export interface RemoveCategoryDialogProps {
  /** The category to delete; undefined while the dialog is closed. */
  category: Category | undefined;
  onClose: () => void;
}
