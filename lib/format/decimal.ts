const PLAIN_DECIMAL = /^(-?)([0-9]+)(?:\.([0-9]+))?$/;

export interface FormatDecimalOptions {
  /** The currency's decimals: always shown, padded with zeros. */
  scale: number;
  /** Thousands separators. Default true. */
  group?: boolean;
  /** `always` adds a `+` to positive amounts. Zero never has a sign. */
  signDisplay?: "auto" | "always";
}

/**
 * Writes a decimal string for people, on the text alone: an amount never becomes a JavaScript number. It does not round.
 * Digits beyond the scale are the server's to decide, so they stay visible unless they are only zeros.
 */
export function formatDecimal(value: string, { scale, group = true, signDisplay = "auto" }: FormatDecimalOptions): string {
  const match = PLAIN_DECIMAL.exec(value);
  if (!match) throw new Error(`Not a plain decimal: ${JSON.stringify(value)}`);
  const integer = match[2]!.replace(/^0+(?=[0-9])/, "");
  const fraction = (match[3] ?? "").replace(/0+$/, "").padEnd(scale, "0");
  const isZero = /^0*$/.test(integer + fraction);
  const sign = isZero ? "" : match[1] === "-" ? "-" : signDisplay === "always" ? "+" : "";
  const grouped = group ? integer.replace(/\B(?=([0-9]{3})+$)/g, ",") : integer;
  return `${sign}${grouped}${fraction === "" ? "" : `.${fraction}`}`;
}
