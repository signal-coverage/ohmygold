import { formatDecimal } from "@/lib/format";
import { amountText } from "./styles";
import type { AmountTextProps } from "./types";
import { toneOf } from "./utils";

export function AmountText({ value, scale, currency, signDisplay }: AmountTextProps) {
  const formatted = formatDecimal(value, { scale, signDisplay });
  return <span className={amountText({ tone: toneOf(formatted) })}>{currency === undefined ? formatted : `${formatted} ${currency}`}</span>;
}
