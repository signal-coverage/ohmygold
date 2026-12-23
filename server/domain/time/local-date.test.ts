import { describe, expect, it } from "vitest";
import { dateOf, endOfDate } from "@/server/domain/time/local-date";

describe("dateOf", () => {
  it("is the day that was typed: an operation at 22:00 keeps that day", () => {
    expect(dateOf(new Date("2026-02-28T22:00:00Z"))).toBe("2026-02-28");
    expect(dateOf(new Date("2026-03-01T00:00:00Z"))).toBe("2026-03-01");
  });
});

describe("endOfDate", () => {
  it("is the last millisecond of the day", () => {
    expect(endOfDate("2026-03-10").toISOString()).toBe("2026-03-10T23:59:59.999Z");
  });

  it("refuses what is not a day of the calendar", () => {
    expect(() => endOfDate("10/03/2026")).toThrow();
    expect(() => endOfDate("2026-02-30")).toThrow();
  });
});
