export interface MoneyFieldProps {
  label: string;
  currency: string;
  /** The currency's decimals. */
  scale: number;
  /** What the person typed, as is. Pass it through `parseAmountInput` before sending it. */
  value: string;
  onChange: (value: string) => void;
  /** For a balance: a debt or an overdraft is below zero. */
  allowNegative?: boolean;
  description?: string;
  /** The form's own error; it wins over the field's. */
  errorMessage?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
}
