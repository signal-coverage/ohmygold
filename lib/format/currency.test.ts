import { describe, expect, it } from "vitest";
import { currencyName } from "./currency";
import { valuationText } from "./valuation";

describe("currency names", () => {
  it("names a system currency in Spanish by its code", () => {
    expect(currencyName("ARS", "Argentine Peso")).toBe("Peso argentino");
    expect(currencyName("USD", "US Dollar")).toBe("Dólar estadounidense");
  });

  it("keeps the stored name of a code it does not know", () => {
    expect(currencyName("XYZ", "My Coin")).toBe("My Coin");
  });
});

describe("valuation text", () => {
  it("says how a report was valued", () => {
    expect(valuationText("closing rate")).toBe("tipo de cambio de cierre");
    expect(valuationText("rate at each entry date")).toBe("tipo de cambio de la fecha de cada asiento");
  });
});
