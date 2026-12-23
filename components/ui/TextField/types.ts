export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  description?: string;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  name?: string;
  /** Never `number`: an amount is text end to end. */
  type?: "text" | "date" | "time" | "search";
  inputMode?: "text" | "decimal";
  placeholder?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
