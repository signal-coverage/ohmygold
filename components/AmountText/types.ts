export interface AmountTextProps {
  /** Plain decimal text, as the API sends it. */
  value: string;
  scale: number;
  currency?: string;
  /** `always` for movements, where a gain must read as `+`. */
  signDisplay?: "auto" | "always";
}
