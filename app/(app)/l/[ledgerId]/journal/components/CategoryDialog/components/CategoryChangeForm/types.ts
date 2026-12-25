import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import type { JournalItem } from "../../../JournalScreen/types";

export interface CategoryChangeFormProps {
  item: JournalItem;
  /** Every type together. */
  categories: readonly CategoryListItem[];
  /** Changed, or given up. */
  onDone: () => void;
}

export interface CategoryChangeValues {
  categoryId: string | null;
}
