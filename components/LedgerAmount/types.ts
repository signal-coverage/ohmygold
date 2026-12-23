import type { AmountTextProps } from "@/components/AmountText";

export interface LedgerAmountProps extends Pick<AmountTextProps, "value" | "signDisplay"> {
  currency: string;
  /** Where a heading already names the currency. */
  isCurrencyHidden?: boolean;
}
