import type { LocalDateTime } from "@/lib/format";
import type { JournalItem } from "../../../JournalScreen/types";

export interface ReverseFormProps {
  item: JournalItem;
  /** Reversed, or given up. */
  onDone: () => void;
}

export interface ReversalValues {
  reason: string;
  isDateChosen: boolean;
  at: LocalDateTime;
}

export interface ReversalRequest {
  reason: string;
  /** Left out, the server dates it like the operation, or today when that day is locked. */
  effectiveAt?: string;
}
