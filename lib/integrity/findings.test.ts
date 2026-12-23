import { describe, expect, it } from "vitest";
import { findingText } from "@/lib/integrity/findings";

const ARS = { code: "ARS", scale: 2 };
const MESSAGE = "Se declaró 1000 y la contabilidad da 988.5 al 2026-12-01T13:00:00.000Z";

describe("findingText", () => {
  it("puts a declared balance that does not match in words", () => {
    expect(findingText({ code: "ASSERTION_MISMATCH", message: MESSAGE }, ARS)).toBe("Usted declaró 1.000,00 ARS el 1 dic 2026, 13:00, pero la contabilidad indica 988,50 ARS.");
  });

  it("writes the figures for people even when their currency is not known", () => {
    expect(findingText({ code: "ASSERTION_MISMATCH", message: MESSAGE }, undefined)).toBe("Usted declaró 1.000 el 1 dic 2026, 13:00, pero la contabilidad indica 988,5.");
  });

  it("uses the decimal point when asked", () => {
    expect(findingText({ code: "ASSERTION_MISMATCH", message: MESSAGE }, ARS, ".")).toContain("1,000.00 ARS");
  });

  it("leaves anything else as it comes", () => {
    expect(findingText({ code: "SEQ_GAP", message: "Expected entry seq 3 but found 4" }, ARS)).toBe("Expected entry seq 3 but found 4");
  });
});
