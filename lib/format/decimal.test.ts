import { describe, expect, it } from "vitest";
import { formatDecimal, toInputText } from "@/lib/format/decimal";

describe("formatDecimal", () => {
  it.each([
    ["1234567.5", 2, "1.234.567,50"],
    ["999", 2, "999,00"],
    ["1000", 0, "1.000"],
    ["-1234.5", 2, "-1.234,50"],
    ["0.000000000000000001", 18, "0,000000000000000001"],
    ["007.10", 2, "7,10"],
    ["100000", 0, "100.000"],
  ])("formats %s at scale %i as %s", (value, scale, expected) => {
    expect(formatDecimal(value, { scale })).toBe(expected);
  });

  it("uses the decimal point and grouping commas when asked", () => {
    expect(formatDecimal("1234567.5", { scale: 2, decimalSeparator: "." })).toBe("1,234,567.50");
  });

  it("keeps every digit of an amount no JavaScript number can hold", () => {
    expect(formatDecimal("9007199254740993.000000000000000001", { scale: 18 })).toBe("9.007.199.254.740.993,000000000000000001");
  });

  it("drops zeros beyond the scale but never hides a digit that means something", () => {
    expect(formatDecimal("10.5000", { scale: 2 })).toBe("10,50");
    expect(formatDecimal("10.5050", { scale: 2 })).toBe("10,505");
    expect(formatDecimal("3.000", { scale: 0 })).toBe("3");
  });

  it("can leave the grouping out", () => {
    expect(formatDecimal("1234567.5", { scale: 2, group: false })).toBe("1234567,50");
  });

  it("shows a plus sign when asked, and no sign on zero", () => {
    expect(formatDecimal("5", { scale: 2, signDisplay: "always" })).toBe("+5,00");
    expect(formatDecimal("-5", { scale: 2, signDisplay: "always" })).toBe("-5,00");
    expect(formatDecimal("0", { scale: 2, signDisplay: "always" })).toBe("0,00");
    expect(formatDecimal("-0.00", { scale: 2 })).toBe("0,00");
  });

  it.each(["", "1e5", "NaN", "1,000", "1,5", " 1", "١٢٣", ".5"])("refuses %j rather than show a wrong amount", (value) => {
    expect(() => formatDecimal(value, { scale: 2 })).toThrow("Not a plain decimal");
  });
});

describe("toInputText", () => {
  it("writes a plain decimal as a field takes it: the chosen separator, no grouping, every digit", () => {
    expect(toInputText("1234.500")).toBe("1234,500");
    expect(toInputText("-0.5")).toBe("-0,5");
    expect(toInputText("1000")).toBe("1000");
    expect(toInputText("1234.5", ".")).toBe("1234.5");
  });
});
