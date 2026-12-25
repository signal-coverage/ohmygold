import type { Category } from "../../types";

export interface CategoryListProps {
  /** Names the list. */
  label: string;
  categories: readonly Category[];
  readOnlyReason: string | undefined;
  onEdit: (category: Category) => void;
  onRemove: (category: Category) => void;
}
