import { describe, expect, it } from "vitest";
import { trendPoints } from "./utils";

const BOX = { width: 100, height: 24, inset: 2 };

describe("trendPoints", () => {
  it("spreads the months across the width, from zero at the bottom to the largest at the top", () => {
    expect(trendPoints(["0", "50", "100"], BOX)).toBe("0,22 50,12 100,2");
  });

  it("draws a flat line along the bottom when every month is zero", () => {
    expect(trendPoints(["0", "0", "0"], BOX)).toBe("0,22 50,22 100,22");
  });

  it("draws a single month as a line across", () => {
    expect(trendPoints(["7"], BOX)).toBe("0,2 100,2");
  });

  it("draws nothing for no months", () => {
    expect(trendPoints([], BOX)).toBe("");
  });

  it("keeps an amount below zero on the bottom line", () => {
    expect(trendPoints(["-10", "10"], BOX)).toBe("0,22 100,2");
  });
});
