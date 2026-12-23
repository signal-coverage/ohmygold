import { formatDecimal } from "./decimal";

/** "1 USD = 1,250.5 ARS": which way it goes cannot be misread. */
export function rateText({ base, quote, rate }: { base: string; quote: string; rate: string }): string {
  return `1 ${base} = ${formatDecimal(rate, { scale: 0 })} ${quote}`;
}
