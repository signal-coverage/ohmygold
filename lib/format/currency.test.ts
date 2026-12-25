import { describe, expect, it } from "vitest";
import { currencyName } from "./currency";

describe("currency names", () => {
  it("names a system currency in Spanish by its code", () => {
    expect(currencyName("ARS", "Argentine Peso")).toBe("Peso argentino");
    expect(currencyName("USD", "US Dollar")).toBe("Dólar estadounidense");
  });

  it("keeps the stored name of a code it does not know", () => {
    expect(currencyName("XYZ", "My Coin")).toBe("My Coin");
  });
});
