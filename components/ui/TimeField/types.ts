export interface TimeFieldProps {
  label: string;
  /** `HH:MM`, or empty. */
  value: string;
  onChange: (value: string) => void;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
