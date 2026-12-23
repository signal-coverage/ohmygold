// The one place that says how people read and type numbers. Canonical text (API, database, domain values, workbook) always
// has a decimal point and no grouping; only what a person sees or types follows this choice. Every function that writes or
// reads a number for a person takes it as a parameter, so a user setting only has to pass its value in.
// It lives in the domain because error messages quote figures, and the layers above may all import it.

/** The other mark groups the thousands. */
export type DecimalSeparator = "," | ".";

export const DEFAULT_DECIMAL_SEPARATOR: DecimalSeparator = ",";

export function groupSeparatorOf(decimalSeparator: DecimalSeparator): "," | "." {
  return decimalSeparator === "," ? "." : ",";
}

/** Puts the thousands separators into a run of digits. */
export function groupThousands(digits: string, decimalSeparator: DecimalSeparator = DEFAULT_DECIMAL_SEPARATOR): string {
  return digits.replace(/\B(?=([0-9]{3})+$)/g, groupSeparatorOf(decimalSeparator));
}

const PLAIN_DECIMAL = /^(-?)([0-9]+)(?:\.([0-9]+))?$/;

export interface FormatDecimalOptions {
  /** The currency's decimals: always shown, padded with zeros. */
  scale: number;
  /** Thousands separators. Default true. */
  group?: boolean;
  /** `always` adds a `+` to positive amounts. Zero never has a sign. */
  signDisplay?: "auto" | "always";
  decimalSeparator?: DecimalSeparator;
}

/**
 * Writes a decimal string for people, on the text alone: an amount never becomes a JavaScript number. It does not round.
 * Digits beyond the scale are the server's to decide, so they stay visible unless they are only zeros.
 */
export function formatDecimal(value: string, { scale, group = true, signDisplay = "auto", decimalSeparator = DEFAULT_DECIMAL_SEPARATOR }: FormatDecimalOptions): string {
  const match = PLAIN_DECIMAL.exec(value);
  if (!match) throw new Error(`Not a plain decimal: ${JSON.stringify(value)}`);
  const integer = match[2]!.replace(/^0+(?=[0-9])/, "");
  const fraction = (match[3] ?? "").replace(/0+$/, "").padEnd(scale, "0");
  const isZero = /^0*$/.test(integer + fraction);
  const sign = isZero ? "" : match[1] === "-" ? "-" : signDisplay === "always" ? "+" : "";
  const grouped = group ? groupThousands(integer, decimalSeparator) : integer;
  return `${sign}${grouped}${fraction === "" ? "" : `${decimalSeparator}${fraction}`}`;
}

/**
 * A figure inside a sentence: every digit it has, and no more. What is not a plain decimal, such as `NaN`, stays as it is:
 * a message about something gone wrong must not fail while being written.
 */
export function figureText(value: string, decimalSeparator?: DecimalSeparator): string {
  return PLAIN_DECIMAL.test(value) ? formatDecimal(value, { scale: 0, decimalSeparator }) : value;
}
