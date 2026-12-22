import { describe, expect, it } from "vitest";
import { d, roundHalfEven } from "@/server/domain/money/decimal";

describe("d", () => {
  it("adds exactly (0.1 + 0.2 = 0.3)", () => {
    expect(d("0.1").plus(d("0.2")).equals(d("0.3"))).toBe(true);
  });

  it("rejects JavaScript numbers", () => {
    expect(() => d(0.1 as unknown as string)).toThrow(TypeError);
  });
});

describe("roundHalfEven", () => {
  it.each([
    ["2.345", 2, "2.34"],
    ["2.355", 2, "2.36"],
    ["-2.345", 2, "-2.34"],
    ["0.5", 0, "0"],
    ["1.5", 0, "2"],
  ])("rounds %s to %i places as %s", (value, scale, expected) => {
    expect(roundHalfEven(d(value), scale).toString()).toBe(expected);
  });
});
