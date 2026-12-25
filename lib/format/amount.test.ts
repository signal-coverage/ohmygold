import { describe, expect, it } from "vitest";
import { amountErrorMessage, figureOf, parseAmountInput } from "@/lib/format/amount";
import { toInputText } from "@/lib/format/decimal";

describe("figureOf", () => {
  it("reads two ways of writing one figure alike", () => {
    for (const text of ["1234,5", "1.234,50", " 01234,500 "]) expect(figureOf(text)).toBe("1234.5");
    expect(figureOf("10,00")).toBe("10");
    expect(figureOf("100")).toBe("100");
  });

  it("leaves what says no figure as it is", () => {
    expect(figureOf("")).toBe("");
    expect(figureOf("1.5")).toBe("1.5");
  });
});

describe("parseAmountInput", () => {
  it.each([
    ["10", 2, "10"],
    ["10,50", 2, "10.50"],
    [" 10,5 ", 2, "10.5"],
    [",5", 2, "0.5"],
    ["5,", 2, "5"],
    ["007", 2, "7"],
    ["0", 2, "0"],
    ["0,000000000000000001", 18, "0.000000000000000001"],
    ["9007199254740993", 0, "9007199254740993"],
    ["1.500", 2, "1500"],
    ["1.500,50", 2, "1500.50"],
    ["1.000,5", 2, "1000.5"],
    ["12.345.678,9", 2, "12345678.9"],
    ["1.500", 18, "1500"],
    ["1.000", 0, "1000"],
  ])("accepts %j at scale %i as %s", (text, scale, value) => {
    expect(parseAmountInput(text, scale)).toEqual({ ok: true, value });
  });

  it.each([
    ["", 2, "EMPTY"],
    ["   ", 2, "EMPTY"],
    ["1e5", 2, "EXPONENT"],
    ["1E-5", 8, "EXPONENT"],
    ["1,5e3", 2, "EXPONENT"],
    ["-5", 2, "NEGATIVE"],
    ["\u22125", 2, "NEGATIVE"],
    ["-0", 2, "NEGATIVE"],
    ["١٢٣", 2, "NOT_A_NUMBER"],
    ["\uFF11\uFF12", 2, "NOT_A_NUMBER"],
    ["abc", 2, "NOT_A_NUMBER"],
    ["-", 2, "NOT_A_NUMBER"],
    [".", 2, "NOT_A_NUMBER"],
    [",", 2, "NOT_A_NUMBER"],
    ["+5", 2, "NOT_A_NUMBER"],
    ["0x10", 2, "NOT_A_NUMBER"],
    ["Infinity", 2, "NOT_A_NUMBER"],
    ["1 000", 2, "NOT_A_NUMBER"],
    ["10.50", 2, "MISPLACED_SEPARATOR"],
    ["10.5", 18, "MISPLACED_SEPARATOR"],
    ["1.00,5", 2, "MISPLACED_SEPARATOR"],
    ["1,000.50", 2, "MISPLACED_SEPARATOR"],
    ["1.2.3", 2, "MISPLACED_SEPARATOR"],
    ["1,2,3", 2, "MISPLACED_SEPARATOR"],
    ["0.500", 2, "MISPLACED_SEPARATOR"],
    ["01.000", 2, "MISPLACED_SEPARATOR"],
    ["1000.000", 2, "MISPLACED_SEPARATOR"],
    ["1.0000", 2, "MISPLACED_SEPARATOR"],
    ["1..000", 2, "MISPLACED_SEPARATOR"],
    ["1.000.", 2, "MISPLACED_SEPARATOR"],
    [".500", 2, "MISPLACED_SEPARATOR"],
    ["0,000000000000000001", 2, "TOO_MANY_DECIMALS"],
    ["1,000", 2, "TOO_MANY_DECIMALS"],
    ["1,5", 0, "TOO_MANY_DECIMALS"],
  ])("rejects %j at scale %i as %s", (text, scale, reason) => {
    expect(parseAmountInput(text, scale)).toEqual({ ok: false, reason });
  });

  it("swaps the two separators for a reader who uses the decimal point", () => {
    const options = { decimalSeparator: "." } as const;
    expect(parseAmountInput("1,500.50", 2, options)).toEqual({ ok: true, value: "1500.50" });
    expect(parseAmountInput("10.50", 2, options)).toEqual({ ok: true, value: "10.50" });
    expect(parseAmountInput("10,50", 2, options)).toEqual({ ok: false, reason: "MISPLACED_SEPARATOR" });
  });

  it.each([",", "."] as const)("reads back unchanged what it pre-fills with %j as the decimal separator", (decimalSeparator) => {
    for (const value of ["0", "10.5", "1.500", "1500", "1234567.000000000000000001", "-0.5", "-12345.67"]) {
      const typed = toInputText(value, decimalSeparator);
      expect(parseAmountInput(typed, 18, { allowNegative: true, decimalSeparator })).toEqual({ ok: true, value });
    }
  });
});

describe("parseAmountInput with a sign allowed", () => {
  it.each([
    ["-5", "-5"],
    ["\u22125,50", "-5.50"],
    ["-1.500,50", "-1500.50"],
    ["5", "5"],
    ["-0", "0"],
    ["-0,00", "0.00"],
  ])("accepts %j as %s", (text, value) => {
    expect(parseAmountInput(text, 2, { allowNegative: true })).toEqual({ ok: true, value });
  });

  it("still refuses what is not an amount", () => {
    expect(parseAmountInput("--5", 2, { allowNegative: true })).toEqual({ ok: false, reason: "NOT_A_NUMBER" });
    expect(parseAmountInput("-5,123", 2, { allowNegative: true })).toEqual({ ok: false, reason: "TOO_MANY_DECIMALS" });
    expect(parseAmountInput("-10.50", 2, { allowNegative: true })).toEqual({ ok: false, reason: "MISPLACED_SEPARATOR" });
  });
});

describe("amountErrorMessage", () => {
  it("says what to do, with the currency's own limit", () => {
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "USD", scale: 2 })).toBe("Los importes en USD tienen como máximo 2 decimales.");
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "XAU", scale: 1 })).toBe("Los importes en XAU tienen como máximo 1 decimal.");
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "JPY", scale: 0 })).toBe("Los importes en JPY no tienen decimales.");
    expect(amountErrorMessage("NOT_A_NUMBER", { currency: "USD", scale: 2 })).toBe("Use solo los dígitos del 0 al 9 y la coma para los decimales, por ejemplo 1234,50.");
    expect(amountErrorMessage("NOT_A_NUMBER", { currency: "JPY", scale: 0 })).toBe("Use solo los dígitos del 0 al 9, por ejemplo 1234.");
  });

  it("says which mark does what when a separator is out of place", () => {
    expect(amountErrorMessage("MISPLACED_SEPARATOR", { currency: "USD", scale: 2 })).toBe("El punto solo separa los miles, como en 1.500. Para los decimales use la coma, como en 1.234,50.");
    expect(amountErrorMessage("MISPLACED_SEPARATOR", { currency: "JPY", scale: 0 })).toBe("El punto solo separa los miles, como en 1.500.");
    expect(amountErrorMessage("MISPLACED_SEPARATOR", { currency: "USD", scale: 2, decimalSeparator: "." })).toBe("La coma solo separa los miles, como en 1,500. Para los decimales use el punto, como en 1,234.50.");
  });
});
