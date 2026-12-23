import type { JournalItem } from "../JournalScreen/types";

export interface JournalEntryProps {
  item: JournalItem;
  /** The entry that reverses this one. */
  reversal: JournalItem | undefined;
  /** Whether an operation has a row on the page to link to. */
  isLoaded: (operationId: string) => boolean;
}
