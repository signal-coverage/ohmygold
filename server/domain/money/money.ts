import { DomainError } from "@/server/domain/errors";
import { type Decimal, type DecimalInput, d, roundHalfEven } from "@/server/domain/money/decimal";
import { figureText } from "@/server/domain/money/number-format";

export interface Currency {
  readonly code: string;
  readonly kind: "FIAT" | "CRYPTO";
  readonly scale: number;
}

export class AmountPrecisionError extends DomainError {
  constructor(amount: Decimal, currency: Currency) {
    super("AMOUNT_PRECISION", `${figureText(amount.toFixed())} tiene más de ${currency.scale} decimales para ${currency.code}`);
  }
}

export class CurrencyMismatchError extends DomainError {
  constructor(left: Currency, right: Currency) {
    super("CURRENCY_MISMATCH", `No se puede combinar ${left.code} con ${right.code}`);
  }
}

export class Money {
  private constructor(
    readonly amount: Decimal,
    readonly currency: Currency,
  ) {}

  /** Exact amount; throws if it has more decimals than the currency scale (never rounds silently). */
  static of(amount: DecimalInput, currency: Currency): Money {
    const value = d(amount);
    if (value.decimalPlaces() > currency.scale) throw new AmountPrecisionError(value, currency);
    return new Money(value, currency);
  }

  /** Computed amount, rounded half-even to the currency scale. */
  static rounded(value: DecimalInput, currency: Currency): Money {
    return new Money(roundHalfEven(d(value), currency.scale), currency);
  }

  plus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.plus(other.amount), this.currency);
  }

  minus(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.amount.minus(other.amount), this.currency);
  }

  negate(): Money {
    return new Money(this.amount.negated(), this.currency);
  }

  isZero(): boolean {
    return this.amount.isZero();
  }

  isPositive(): boolean {
    return this.amount.greaterThan(0);
  }

  equals(other: Money): boolean {
    return this.currency.code === other.currency.code && this.amount.equals(other.amount);
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency.code !== other.currency.code) throw new CurrencyMismatchError(this.currency, other.currency);
  }
}
