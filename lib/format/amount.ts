import { DEFAULT_DECIMAL_SEPARATOR, formatDecimal, groupSeparatorOf, type DecimalSeparator } from "@/server/domain/money/number-format";

export type AmountInputError = "EMPTY" | "NOT_A_NUMBER" | "MISPLACED_SEPARATOR" | "NEGATIVE" | "TOO_MANY_DECIMALS" | "EXPONENT";
export type AmountInput = { ok: true; value: string } | { ok: false; reason: AmountInputError };

const EXPONENT = /^[+-]?[0-9.,]+e[+-]?[0-9]+$/i;
const DIGITS_AND_SEPARATORS = /^[0-9.,]*[0-9][0-9.,]*$/;
const MINUS = /^[-\u2212]/;

/** The integer part, with or without well-formed thousands grouping, then the decimals; or the decimals alone. */
const unsignedPattern = (decimalSeparator: DecimalSeparator) => {
  const [decimal, group] = [`[${decimalSeparator}]`, `[${groupSeparatorOf(decimalSeparator)}]`];
  return new RegExp(`^(?:([1-9][0-9]{0,2}(?:${group}[0-9]{3})+|[0-9]+)(?:${decimal}([0-9]*))?|${decimal}([0-9]+))$`);
};

/**
 * Checks what a person typed as an amount and returns it as the plain decimal text the API takes. Amounts are entered
 * unsigned: the operation decides the direction. The thousands separator is taken only where it groups three digits:
 * anywhere else the text is refused, never read another way, because guessing wrong is off by a factor of a thousand.
 * `allowNegative` is for a balance, which has a direction of its own.
 */
export function parseAmountInput(
  text: string,
  scale: number,
  { allowNegative = false, decimalSeparator = DEFAULT_DECIMAL_SEPARATOR }: { allowNegative?: boolean; decimalSeparator?: DecimalSeparator } = {},
): AmountInput {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, reason: "EMPTY" };
  if (EXPONENT.test(trimmed)) return { ok: false, reason: "EXPONENT" };
  const isNegative = MINUS.test(trimmed);
  const unsigned = isNegative ? trimmed.slice(1) : trimmed;
  const match = unsignedPattern(decimalSeparator).exec(unsigned);
  if (!match) return { ok: false, reason: DIGITS_AND_SEPARATORS.test(unsigned) ? "MISPLACED_SEPARATOR" : "NOT_A_NUMBER" };
  if (isNegative && !allowNegative) return { ok: false, reason: "NEGATIVE" };
  const fraction = match[2] ?? match[3] ?? "";
  if (fraction.length > scale) return { ok: false, reason: "TOO_MANY_DECIMALS" };
  const integer = (match[1] ?? "0").replaceAll(groupSeparatorOf(decimalSeparator), "").replace(/^0+(?=[0-9])/, "");
  const value = fraction === "" ? integer : `${integer}.${fraction}`;
  return { ok: true, value: isNegative && /[1-9]/.test(value) ? `-${value}` : value };
}

/** The figure a typed amount says, however it is written, to tell two of them apart. What says none stays as it is. */
export function figureOf(text: string): string {
  // More decimals than any currency has: whether there are too many is for the field's own check.
  const parsed = parseAmountInput(text, 18);
  if (!parsed.ok) return text;
  return parsed.value.includes(".") ? parsed.value.replace(/\.?0+$/, "") : parsed.value;
}

const MARK_NAMES = { ",": "coma", ".": "punto" } as const;
const ARTICLES = { ",": "La", ".": "El" } as const;

/** The sentence a reader sees for each reason. */
export function amountErrorMessage(
  reason: AmountInputError,
  { currency, scale, decimalSeparator = DEFAULT_DECIMAL_SEPARATOR }: { currency: string; scale: number; decimalSeparator?: DecimalSeparator },
): string {
  const example = (value: string, group = true) => formatDecimal(value, { scale: 0, group, decimalSeparator });
  switch (reason) {
    case "EMPTY":
      return "Ingrese un importe.";
    case "NOT_A_NUMBER":
      return `Use solo los dígitos del 0 al 9${scale > 0 ? ` y ${ARTICLES[decimalSeparator].toLowerCase()} ${MARK_NAMES[decimalSeparator]} para los decimales` : ""}, por ejemplo ${scale > 0 ? formatDecimal("1234.5", { scale: 2, group: false, decimalSeparator }) : "1234"}.`;
    case "MISPLACED_SEPARATOR": {
      const group = groupSeparatorOf(decimalSeparator);
      const grouping = `${ARTICLES[group]} ${MARK_NAMES[group]} solo separa los miles, como en ${example("1500")}.`;
      if (scale === 0) return grouping;
      const article = ARTICLES[decimalSeparator].toLowerCase();
      return `${grouping} Para los decimales use ${article} ${MARK_NAMES[decimalSeparator]}, como en ${formatDecimal("1234.5", { scale: 2, decimalSeparator })}.`;
    }
    case "NEGATIVE":
      return "Ingrese un importe positivo. El tipo de operación define el sentido.";
    case "EXPONENT":
      return "Escriba el importe completo, sin exponente.";
    case "TOO_MANY_DECIMALS":
      return scale === 0 ? `Los importes en ${currency} no tienen decimales.` : `Los importes en ${currency} tienen como máximo ${scale} ${scale === 1 ? "decimal" : "decimales"}.`;
  }
}
