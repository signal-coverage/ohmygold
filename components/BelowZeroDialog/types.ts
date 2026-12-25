import type { BelowZeroPrompt } from "@/lib/forms/useForm";

export interface BelowZeroDialogProps {
  /** The refused write to ask about; the dialog is closed without one. */
  belowZero?: BelowZeroPrompt;
}
