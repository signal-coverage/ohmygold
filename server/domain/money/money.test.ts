import { describe, expect, it } from "vitest";
import { AmountPrecisionError, CurrencyMismatchError, Money, type Currency } from "@/server/domain/money/money";

const ARS: Currency = { code: "ARS", kind: "FIAT", scale: 2 };
const USD: Currency = { code: "USD", kind: "FIAT", scale: 2 };

describe("Money", () => {
  it("rejects an amount with more decimals than the currency scale", () => {
    expect(() => Money.of("10.001", ARS)).toThrow(AmountPrecisionError);
  });

  it("accepts an amount within the scale", () => {
    expect(Money.of("10.00", ARS).amount.toString()).toBe("10");
  });

  it("rounds computed values half-even at the currency scale", () => {
    expect(Money.rounded("10.005", ARS).amount.toString()).toBe("10");
    expect(Money.rounded("10.015", ARS).amount.toString()).toBe("10.02");
  });

  it("refuses to add amounts of different currencies", () => {
    expect(() => Money.of("1", ARS).plus(Money.of("1", USD))).toThrow(CurrencyMismatchError);
  });

  it("negation cancels the original amount", () => {
    expect(Money.of("5", ARS).negate().plus(Money.of("5", ARS)).isZero()).toBe(true);
  });

  it("reports sign and equality", () => {
    expect(Money.of("5", ARS).isPositive()).toBe(true);
    expect(Money.of("0", ARS).isPositive()).toBe(false);
    expect(Money.of("5", ARS).equals(Money.of("5.00", ARS))).toBe(true);
    expect(Money.of("5", ARS).equals(Money.of("5", USD))).toBe(false);
  });
});
