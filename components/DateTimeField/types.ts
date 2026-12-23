import type { LocalDateTime } from "@/lib/format";

export interface DateTimeFieldProps {
  /** Names the pair, such as "Effective at". */
  label: string;
  /** What the person chose, in the ledger's timezone. Pass it through `toInstant` before sending it. */
  value: LocalDateTime;
  onChange: (value: LocalDateTime) => void;
  timezone: string;
  errorMessage?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
