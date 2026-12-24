import { describe, expect, it } from "vitest";
import { moneyText } from "./money";

describe("moneyText", () => {
  it("writes dollars with their sign first, and any other currency with its code after", () => {
    expect(moneyText("90", { currency: "USD", scale: 2 })).toBe("US$ 90,00");
    expect(moneyText("1210", { currency: "ARS", scale: 2 })).toBe("1.210,00 ARS");
    expect(moneyText("0.01", { currency: "BTC", scale: 8 })).toBe("0,01000000 BTC");
  });

  it("writes a negative amount with a minus sign, in front of the whole figure", () => {
    expect(moneyText("-250", { currency: "ARS", scale: 2 })).toBe("\u2212250,00 ARS");
    expect(moneyText("-5", { currency: "USD", scale: 2 })).toBe("\u2212US$ 5,00");
  });

  it("adds a plus to a gain only when asked, and never to zero", () => {
    expect(moneyText("500", { currency: "ARS", scale: 2, signDisplay: "always" })).toBe("+500,00 ARS");
    expect(moneyText("5", { currency: "USD", scale: 2, signDisplay: "always" })).toBe("+US$ 5,00");
    expect(moneyText("500", { currency: "ARS", scale: 2 })).toBe("500,00 ARS");
    expect(moneyText("0", { currency: "ARS", scale: 2, signDisplay: "always" })).toBe("0,00 ARS");
  });
});
