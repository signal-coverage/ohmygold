export interface FileFieldProps {
  label: string;
  value: File | null;
  onChange: (file: File | null) => void;
  /** Extensions to offer, such as `.xlsx`. What is chosen still has to be checked. */
  accept: string;
  description?: string;
  /** Setting it marks the field invalid. */
  errorMessage?: string;
  isRequired?: boolean;
}
