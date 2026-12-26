import type { ReactNode } from "react";
import type { BelowZeroPrompt } from "@/lib/forms/useForm";

export interface FormProps {
  /** The form's accessible name. */
  label: string;
  children: ReactNode;
  submitLabel: string;
  submitVariant?: "primary" | "danger";
  onSubmit: () => void;
  isSubmitting?: boolean;
  /** Why nothing can be submitted; `useCurrentLedger().readOnlyReason`. */
  readOnlyReason?: string;
  /** A sentence, or an alert of the form's own that also offers a way out. */
  error?: ReactNode;
  /** `useForm().belowZero`: asked about in a dialog over the form. */
  belowZero?: BelowZeroPrompt;
  /** Buttons next to the submit one. */
  actions?: ReactNode;
}
