import DecimalBase from "decimal.js";
import { DomainError } from "@/server/domain/errors";

export const Decimal = DecimalBase.clone({
  precision: 60,
  rounding: DecimalBase.ROUND_HALF_EVEN,
});
export type Decimal = InstanceType<typeof Decimal>;

/** Money-safe input: a decimal string or a Decimal. JavaScript numbers are never accepted. */
export type DecimalInput = string | Decimal;

export class InvalidDecimalError extends DomainError {
  constructor(message: string) {
    super("DECIMAL_INVALID", message);
  }
}

const PLAIN_DECIMAL = /^-?\d+(\.\d+)?$/;

/** Only plain, finite decimals: no NaN, Infinity, hex, exponent notation or surrounding whitespace. */
export function d(value: DecimalInput): Decimal {
  if (typeof value !== "string" && !Decimal.isDecimal(value)) {
    throw new TypeError("Decimal input must be a string or a Decimal, never a number");
  }
  if (typeof value === "string" && !PLAIN_DECIMAL.test(value)) {
    throw new InvalidDecimalError(`No es un número decimal simple: ${JSON.stringify(value)}`);
  }
  const result = new Decimal(value);
  if (!result.isFinite()) throw new InvalidDecimalError("El número debe ser finito");
  return result;
}

export function roundHalfEven(value: Decimal, scale: number): Decimal {
  return value.toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN);
}
