import { describe, expect, it } from "vitest";
import { amountErrorMessage, parseAmountInput } from "@/lib/format/amount";

describe("parseAmountInput", () => {
  it.each([
    ["10", 2, "10"],
    ["10.50", 2, "10.50"],
    [" 10.5 ", 2, "10.5"],
    [".5", 2, "0.5"],
    ["5.", 2, "5"],
    ["007", 2, "7"],
    ["0", 2, "0"],
    ["0.000000000000000001", 18, "0.000000000000000001"],
    ["9007199254740993", 0, "9007199254740993"],
  ])("accepts %j at scale %i as %s", (text, scale, value) => {
    expect(parseAmountInput(text, scale)).toEqual({ ok: true, value });
  });

  it.each([
    ["", 2, "EMPTY"],
    ["   ", 2, "EMPTY"],
    ["1e5", 2, "EXPONENT"],
    ["1E-5", 8, "EXPONENT"],
    ["-5", 2, "NEGATIVE"],
    ["\u22125", 2, "NEGATIVE"],
    ["-0", 2, "NEGATIVE"],
    ["١٢٣", 2, "NOT_A_NUMBER"],
    ["\uFF11\uFF12", 2, "NOT_A_NUMBER"],
    ["abc", 2, "NOT_A_NUMBER"],
    ["-", 2, "NOT_A_NUMBER"],
    [".", 2, "NOT_A_NUMBER"],
    ["+5", 2, "NOT_A_NUMBER"],
    ["1.2.3", 2, "NOT_A_NUMBER"],
    ["0x10", 2, "NOT_A_NUMBER"],
    ["Infinity", 2, "NOT_A_NUMBER"],
    ["1 000", 2, "NOT_A_NUMBER"],
    ["1,000", 2, "NOT_A_NUMBER"],
    ["1,5", 2, "NOT_A_NUMBER"],
    ["0.000000000000000001", 2, "TOO_MANY_DECIMALS"],
    ["1.500", 2, "TOO_MANY_DECIMALS"],
    ["1.5", 0, "TOO_MANY_DECIMALS"],
  ])("rejects %j at scale %i as %s", (text, scale, reason) => {
    expect(parseAmountInput(text, scale)).toEqual({ ok: false, reason });
  });
});

describe("parseAmountInput with a sign allowed", () => {
  it.each([
    ["-5", "-5"],
    ["\u22125.50", "-5.50"],
    ["5", "5"],
    ["-0", "0"],
    ["-0.00", "0.00"],
  ])("accepts %j as %s", (text, value) => {
    expect(parseAmountInput(text, 2, { allowNegative: true })).toEqual({ ok: true, value });
  });

  it("still refuses what is not an amount", () => {
    expect(parseAmountInput("--5", 2, { allowNegative: true })).toEqual({ ok: false, reason: "NOT_A_NUMBER" });
    expect(parseAmountInput("-5.123", 2, { allowNegative: true })).toEqual({ ok: false, reason: "TOO_MANY_DECIMALS" });
  });
});

describe("amountErrorMessage", () => {
  it("says what to do, with the currency's own limit", () => {
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "USD", scale: 2 })).toBe("USD amounts have at most 2 decimals.");
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "XAU", scale: 1 })).toBe("XAU amounts have at most 1 decimal.");
    expect(amountErrorMessage("TOO_MANY_DECIMALS", { currency: "JPY", scale: 0 })).toBe("JPY amounts have no decimals.");
    expect(amountErrorMessage("NOT_A_NUMBER", { currency: "USD", scale: 2 })).toContain("1234.50");
    expect(amountErrorMessage("NOT_A_NUMBER", { currency: "JPY", scale: 0 })).not.toContain(".50");
  });
});
