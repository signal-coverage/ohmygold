import type { QueryStateProps } from "@/components/QueryState";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import type { JournalItem } from "../JournalScreen/types";

export interface CategoryDialogProps {
  /** The movement to give another category; undefined while the dialog is closed. */
  item: JournalItem | undefined;
  categories: QueryStateProps<CategoryListItem[]>["query"];
  onClose: () => void;
}
