import type { ReactNode } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  /** Keeps the label for screen readers only, where the context already says what the control is. */
  isLabelHidden?: boolean;
  options: readonly SelectOption[];
  /** `null` while nothing is chosen. */
  value: string | null;
  onChange: (value: string) => void;
  description?: ReactNode;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  placeholder?: string;
  name?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
