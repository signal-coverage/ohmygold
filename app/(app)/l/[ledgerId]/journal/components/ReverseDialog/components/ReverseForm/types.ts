import type { LocalDateTime } from "@/lib/format";
import type { JournalItem } from "../../../JournalScreen/types";

export interface ReverseFormProps {
  item: JournalItem;
  /** Reversed, or given up. */
  onDone: () => void;
}

export interface ReversalValues {
  reason: string;
  isEarlier: boolean;
  at: LocalDateTime;
}

export interface ReversalRequest {
  reason: string;
  /** Left out, the server dates it at the moment it is recorded. */
  effectiveAt?: string;
}
