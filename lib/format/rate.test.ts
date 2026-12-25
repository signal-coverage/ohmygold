import { describe, expect, it } from "vitest";
import { conversionRateText, rateText } from "@/lib/format/rate";

describe("rateText", () => {
  it("writes a rate with a decimal comma unless told otherwise", () => {
    const rate = { base: "USD", quote: "ARS", rate: "1250.500000000000000000" };
    expect(rateText(rate)).toBe("1 USD = 1.250,5 ARS");
    expect(rateText(rate, ".")).toBe("1 USD = 1,250.5 ARS");
  });
});

describe("conversionRateText", () => {
  const ars = { currency: "ARS", amount: "125000" };
  const usd = { currency: "USD", amount: "100" };

  it("prices one unit of the currency with the smaller number, whichever way the money goes", () => {
    expect(conversionRateText(ars, usd)).toBe("1 USD = 1.250 ARS");
    expect(conversionRateText(usd, ars)).toBe("1 USD = 1.250 ARS");
    expect(conversionRateText({ currency: "USD", amount: "1000" }, { currency: "BTC", amount: "0.0125" })).toBe("1 BTC = 80.000 USD");
  });

  it.each([
    ["3", "10", "3,33333333"],
    ["2", "2.00000001", "1"],
    ["2", "2.00000003", "1,00000002"],
  ])("rounds %s to %s half to even, to 8 decimals", (smaller, larger, rate) => {
    expect(conversionRateText({ currency: "EUR", amount: smaller }, { currency: "USD", amount: larger })).toBe(`1 EUR = ${rate} USD`);
  });

  it.each([
    ["0", "100"],
    ["100", "0"],
    ["-100", "100"],
    ["100", "-100"],
  ])("says nothing of %s for %s", (given, received) => {
    expect(conversionRateText({ currency: "ARS", amount: given }, { currency: "USD", amount: received })).toBeUndefined();
  });
});
