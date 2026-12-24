export interface DatePickerProps {
  label: string;
  /** `YYYY-MM-DD`, or empty. It is typed and read as the app's locale writes a date. */
  value: string;
  onChange: (value: string) => void;
  description?: string;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  /** The first and the last day the calendar offers. What is typed still has to be checked. */
  min?: string;
  max?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
