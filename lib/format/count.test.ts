import { describe, expect, it } from "vitest";
import { countText } from "@/lib/format/count";

describe("countText", () => {
  it("groups thousands with a dot, and with a comma for a reader who uses the decimal point", () => {
    expect(countText(5)).toBe("5");
    expect(countText(5000)).toBe("5.000");
    expect(countText(BigInt("12345678901234567890"))).toBe("12.345.678.901.234.567.890");
    expect(countText(5000, ".")).toBe("5,000");
  });
});
