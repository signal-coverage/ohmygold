export interface RateFieldProps {
  /** The currency being priced in the functional one. */
  foreign: string;
  value: string;
  onChange: (value: string) => void;
  errorMessage?: string;
  /** Why it is asked, when that is not plain. */
  note?: string;
}
