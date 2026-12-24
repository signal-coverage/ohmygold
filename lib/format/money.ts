import { formatDecimal, type FormatDecimalOptions } from "./decimal";

export interface MoneyTextOptions extends Pick<FormatDecimalOptions, "scale" | "signDisplay"> {
  currency: string;
}

/**
 * An amount as the home writes it: `US$ 90,00` for dollars, `1.210,00 ARS` for any other currency. The sign, a true minus
 * (U+2212) or a plus, goes in front of the whole figure.
 */
export function moneyText(value: string, { currency, scale, signDisplay }: MoneyTextOptions): string {
  const formatted = formatDecimal(value, { scale, signDisplay });
  const sign = formatted.startsWith("-") ? "\u2212" : formatted.startsWith("+") ? "+" : "";
  const figure = formatted.slice(sign.length);
  return `${sign}${currency === "USD" ? `US$ ${figure}` : `${figure} ${currency}`}`;
}
