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
  /** For a date: the first and the last one offered. What is typed still has to be checked. */
  min?: string;
  max?: string;
  placeholder?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
