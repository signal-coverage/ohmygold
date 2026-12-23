import { DEFAULT_DECIMAL_SEPARATOR, groupThousands, type DecimalSeparator } from "@/server/domain/money/number-format";

/** A count of things, never an amount. */
export function countText(count: number | bigint, decimalSeparator: DecimalSeparator = DEFAULT_DECIMAL_SEPARATOR): string {
  return groupThousands(String(count), decimalSeparator);
}
