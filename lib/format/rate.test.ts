import { describe, expect, it } from "vitest";
import { rateText } from "@/lib/format/rate";

describe("rateText", () => {
  it("writes a rate with a decimal comma unless told otherwise", () => {
    const rate = { base: "USD", quote: "ARS", rate: "1250.500000000000000000" };
    expect(rateText(rate)).toBe("1 USD = 1.250,5 ARS");
    expect(rateText(rate, ".")).toBe("1 USD = 1,250.5 ARS");
  });
});
