import { describe, expect, it } from "vitest";
import { donutArcs } from "./utils";

describe("donutArcs", () => {
  it("shares the ring of length 100 by amount, each arc starting where the one before ends", () => {
    expect(donutArcs(["300", "100"])).toEqual([
      { length: 75, offset: 0 },
      { length: 25, offset: 75 },
    ]);
  });

  it("gives the whole ring to a single amount", () => {
    expect(donutArcs(["250"])).toEqual([{ length: 100, offset: 0 }]);
  });

  it("draws nothing for nothing, without a NaN", () => {
    expect(donutArcs([])).toEqual([]);
    expect(donutArcs(["0", "0"])).toEqual([
      { length: 0, offset: 0 },
      { length: 0, offset: 0 },
    ]);
  });

  it("gives no arc to an amount below zero", () => {
    expect(donutArcs(["-50", "100"])).toEqual([
      { length: 0, offset: 0 },
      { length: 100, offset: 0 },
    ]);
  });
});
