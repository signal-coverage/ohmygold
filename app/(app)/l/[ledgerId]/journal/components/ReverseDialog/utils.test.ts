import { describe, expect, it } from "vitest";
import { firstChoosableDate } from "./utils";

const now = "2026-12-23T15:00:00.000Z";
const at = (effectiveAt: string, lockedThrough?: string) => firstChoosableDate({ effectiveAt }, { lockedThrough }, now);

describe("firstChoosableDate", () => {
  it("starts at the operation itself while its day is open", () => {
    expect(at("2026-12-01T13:00:00.000Z")).toEqual({ date: "2026-12-01", time: "13:00" });
    expect(at("2026-12-01T13:00:00.000Z", "2026-11-30")).toEqual({ date: "2026-12-01", time: "13:00" });
  });

  it("starts on the first open day when the operation's own is locked", () => {
    expect(at("2026-12-01T13:00:00.000Z", "2026-12-15")).toEqual({ date: "2026-12-16", time: "00:00" });
  });

  it("offers nothing when no day before today is left", () => {
    expect(at("2026-12-23T13:00:00.000Z")).toBeUndefined();
    expect(at("2026-12-01T13:00:00.000Z", "2026-12-22")).toBeUndefined();
    expect(at("2027-01-05T13:00:00.000Z")).toBeUndefined();
  });
});
