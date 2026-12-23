import { DEFAULT_DECIMAL_SEPARATOR, type DecimalSeparator } from "@/server/domain/money/number-format";

export { formatDecimal, type FormatDecimalOptions } from "@/server/domain/money/number-format";

/** A plain decimal as a form field takes it, to pre-fill one: `parseAmountInput` reads it back unchanged. */
export function toInputText(value: string, decimalSeparator: DecimalSeparator = DEFAULT_DECIMAL_SEPARATOR): string {
  return value.replace(".", decimalSeparator);
}
