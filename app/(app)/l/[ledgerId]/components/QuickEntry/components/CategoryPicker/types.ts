import type { CategoryType } from "@/server/application/categories/consts";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";

export interface CategoryPickerProps {
  /** The list on offer, which may be empty. */
  type: CategoryType;
  categories: readonly CategoryListItem[];
  value: string | null;
  errorMessage?: string;
  onChange: (id: string) => void;
  onNew: () => void;
  /** Why no category can be added; `useCurrentLedger().readOnlyReason`. */
  readOnlyReason?: string;
}
