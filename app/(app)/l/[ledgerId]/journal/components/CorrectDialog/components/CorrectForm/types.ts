import type { Account } from "@/lib/accounts/types";
import type { JournalItem } from "../../../JournalScreen/types";

export interface CorrectFormProps {
  item: JournalItem;
  accounts: readonly Account[];
  /** Corrected, or given up. */
  onDone: () => void;
}
