import type { Category } from "../../../../types";

export interface RemoveCategoryFormProps {
  category: Category;
  /** Deleted, or given up. */
  onDone: () => void;
}
