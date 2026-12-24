import { describe, expect, it } from "vitest";
import { pressKey, receivedFor } from "./utils";

describe("pressKey", () => {
  it.each([
    ["12", "3", "123"],
    ["12", ",", "12,"],
    ["12,", ",", "12,"],
    ["", ",", "0,"],
    ["12,5", "back", "12,"],
    ["", "back", ""],
  ] as const)("types on %j the key %j", (text, key, expected) => {
    expect(pressKey(text, key)).toBe(expected);
  });
});

describe("receivedFor", () => {
  it("divides by the rate when the functional currency is what leaves", () => {
    expect(receivedFor({ amount: "120000", rate: "1200", fromIsFunctional: true, scale: 2 })).toBe("100");
  });

  it("multiplies by the rate when the functional currency is what arrives, reading figures as typed", () => {
    expect(receivedFor({ amount: "10", rate: "1.150,5", fromIsFunctional: false, scale: 2 })).toBe("11505");
  });

  it("rounds half to even, to the decimals of what arrives", () => {
    expect(receivedFor({ amount: "1000", rate: "3", fromIsFunctional: true, scale: 2 })).toBe("333.33");
    expect(receivedFor({ amount: "0,25", rate: "0,5", fromIsFunctional: false, scale: 2 })).toBe("0.12");
  });

  it.each([
    ["10", "0"],
    ["10", ""],
    ["", "1200"],
    ["ten", "1200"],
    ["1,5,0", "1200"],
  ])("says nothing for an amount of %j at a rate of %j", (amount, rate) => {
    expect(receivedFor({ amount, rate, fromIsFunctional: true, scale: 2 })).toBe("");
  });
});
