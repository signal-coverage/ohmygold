import { d, roundHalfEven } from "@/server/domain/money/decimal";
import { formatDecimal, type DecimalSeparator } from "@/server/domain/money/number-format";

/** "1 USD = 1.250,5 ARS": which way it goes cannot be misread. */
export function rateText({ base, quote, rate }: { base: string; quote: string; rate: string }, decimalSeparator?: DecimalSeparator): string {
  return `1 ${base} = ${formatDecimal(rate, { scale: 0, decimalSeparator })} ${quote}`;
}

interface Side {
  currency: string;
  /** A plain decimal. */
  amount: string;
}

/**
 * The rate two sides of a conversion stand for, as information: it is never stored. It prices one unit of the currency
 * with the smaller number, so it reads as one or more. Undefined unless both amounts are positive.
 */
export function conversionRateText(given: Side, received: Side): string | undefined {
  if (!d(given.amount).greaterThan("0") || !d(received.amount).greaterThan("0")) return undefined;
  const [base, quote] = d(given.amount).greaterThan(received.amount) ? [received, given] : [given, received];
  const rate = roundHalfEven(d(quote.amount).dividedBy(base.amount), 8).toFixed();
  return rateText({ base: base.currency, quote: quote.currency, rate });
}
