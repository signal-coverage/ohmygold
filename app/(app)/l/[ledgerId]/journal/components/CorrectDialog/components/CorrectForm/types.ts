import type { Account } from "@/lib/accounts/types";
import type { CategoryListItem } from "@/server/application/use-cases/list-categories";
import type { JournalItem } from "../../../JournalScreen/types";

export interface CorrectFormProps {
  item: JournalItem;
  accounts: readonly Account[];
  categories: readonly CategoryListItem[];
  /** Corrected, or given up. */
  onDone: () => void;
}
