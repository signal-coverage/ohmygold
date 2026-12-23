export type AmountInputError = "EMPTY" | "NOT_A_NUMBER" | "NEGATIVE" | "TOO_MANY_DECIMALS" | "EXPONENT";
export type AmountInput = { ok: true; value: string } | { ok: false; reason: AmountInputError };

const EXPONENT = /^[+-]?[0-9.]+e[+-]?[0-9]+$/i;
const UNSIGNED = /^(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))$/;
const MINUS = /^[-\u2212]/;

/**
 * Checks what a person typed as an amount and returns it as the plain decimal text the API takes. Amounts are entered
 * unsigned: the operation decides the direction. A comma is refused, because it is a decimal separator for some readers
 * and a thousands separator for others, and guessing wrong is off by a factor of a thousand. `allowNegative` is for a
 * balance, which has a direction of its own.
 */
export function parseAmountInput(text: string, scale: number, { allowNegative = false }: { allowNegative?: boolean } = {}): AmountInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, reason: "EMPTY" };
  if (EXPONENT.test(trimmed)) return { ok: false, reason: "EXPONENT" };
  const isNegative = MINUS.test(trimmed);
  const match = UNSIGNED.exec(isNegative ? trimmed.slice(1) : trimmed);
  if (!match) return { ok: false, reason: "NOT_A_NUMBER" };
  if (isNegative && !allowNegative) return { ok: false, reason: "NEGATIVE" };
  const fraction = match[2] ?? match[3] ?? "";
  if (fraction.length > scale) return { ok: false, reason: "TOO_MANY_DECIMALS" };
  const integer = (match[1] ?? "0").replace(/^0+(?=[0-9])/, "");
  const value = fraction === "" ? integer : `${integer}.${fraction}`;
  return { ok: true, value: isNegative && /[1-9]/.test(value) ? `-${value}` : value };
}

/** The sentence a reader sees for each reason. */
export function amountErrorMessage(reason: AmountInputError, { currency, scale }: { currency: string; scale: number }): string {
  switch (reason) {
    case "EMPTY":
      return "Enter an amount.";
    case "NOT_A_NUMBER":
      return `Use only the digits 0 to 9${scale > 0 ? " and a decimal point" : ""}, like ${scale > 0 ? "1234.50" : "1234"}.`;
    case "NEGATIVE":
      return "Enter a positive amount. The type of operation decides its direction.";
    case "EXPONENT":
      return "Write the amount in full, without an exponent.";
    case "TOO_MANY_DECIMALS":
      return scale === 0 ? `${currency} amounts have no decimals.` : `${currency} amounts have at most ${scale} ${scale === 1 ? "decimal" : "decimals"}.`;
  }
}
