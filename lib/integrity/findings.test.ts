import { describe, expect, it } from "vitest";
import { findingText } from "@/lib/integrity/findings";

const ARS = { code: "ARS", scale: 2 };
const TZ = "America/Argentina/Buenos_Aires";

describe("findingText", () => {
  it("puts a declared balance that does not match in words", () => {
    const message = "Declared 1000 but derived 988.5 as of 2026-12-01T13:00:00.000Z";
    expect(findingText({ code: "ASSERTION_MISMATCH", message }, ARS, TZ)).toBe("You declared 1,000.00 ARS on Dec 1, 2026, 10:00, but the books say 988.50 ARS.");
  });

  it("leaves anything else as it comes", () => {
    expect(findingText({ code: "SEQ_GAP", message: "Expected entry seq 3 but found 4" }, ARS, TZ)).toBe("Expected entry seq 3 but found 4");
  });

  it("leaves a mismatch as it comes when its currency is not known", () => {
    const message = "Declared 1000 but derived 988.5 as of 2026-12-01T13:00:00.000Z";
    expect(findingText({ code: "ASSERTION_MISMATCH", message }, undefined, TZ)).toBe(message);
  });
});
