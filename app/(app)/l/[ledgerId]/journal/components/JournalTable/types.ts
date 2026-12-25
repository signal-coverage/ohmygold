import type { JournalItem } from "../JournalScreen/types";

export interface JournalTableProps {
  items: readonly JournalItem[];
  reversals: {
    /** The reversal of each reversed operation, by the operation's id. */
    byOriginal: ReadonlyMap<string, JournalItem>;
    /** False while some reversals may still be unknown. */
    isComplete: boolean;
  };
  isFiltered: boolean;
  onReverse: (item: JournalItem) => void;
  onCorrect: (item: JournalItem) => void;
  onChangeCategory: (item: JournalItem) => void;
}
