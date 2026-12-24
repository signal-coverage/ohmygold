import type { ReactNode } from "react";

export interface RadioOption {
  value: string;
  content: ReactNode;
}

export interface RadioGroupProps {
  label: string;
  options: readonly RadioOption[];
  /** `null` while nothing is chosen. */
  value: string | null;
  onChange: (value: string) => void;
  /** Setting it marks the group invalid. */
  errorMessage?: string;
  /** How the options are laid out; one under another by default. */
  optionsClassName?: string;
  optionClassName?: string;
}
