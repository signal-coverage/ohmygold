export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  label: string;
  options: readonly SelectOption[];
  /** `null` while nothing is chosen. */
  value: string | null;
  onChange: (value: string) => void;
  description?: string;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  placeholder?: string;
  name?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
