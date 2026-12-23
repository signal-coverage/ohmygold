import { describe, expect, it } from "vitest";
import { addDays, endOfDay, formatInstant, formatLocalDate, formatMonth, isLocalDate, toInstant, toLocalDateTime } from "@/lib/format/instant";

const NEW_YORK = "America/New_York";

describe("toInstant", () => {
  it("reads the date and time in the ledger's timezone, not the browser's", () => {
    expect(toInstant("2026-12-23", "14:30", "America/Argentina/Buenos_Aires")).toBe("2026-12-23T17:30:00Z");
    expect(toInstant("2026-12-23", "14:30", "Asia/Tokyo")).toBe("2026-12-23T05:30:00Z");
  });

  it("uses the offset in force on each side of a daylight saving change", () => {
    expect(toInstant("2026-03-08", "01:59", NEW_YORK)).toBe("2026-03-08T06:59:00Z");
    expect(toInstant("2026-03-08", "03:00", NEW_YORK)).toBe("2026-03-08T07:00:00Z");
  });

  it("moves a time the clocks skipped forward, on the same day", () => {
    expect(toInstant("2026-03-08", "02:30", NEW_YORK)).toBe("2026-03-08T07:30:00Z");
  });

  it("takes the first of a time the clocks repeated", () => {
    expect(toInstant("2026-11-01", "01:30", NEW_YORK)).toBe("2026-11-01T05:30:00Z");
  });

  it.each([
    ["2026-02-30", "10:00"],
    ["2026-13-01", "10:00"],
    ["", "10:00"],
    ["2026-12-23", ""],
    ["2026-12-23", "25:00"],
    ["2026-12-23", "10"],
  ])("refuses %j %j", (date, time) => {
    expect(() => toInstant(date, time, NEW_YORK)).toThrow(RangeError);
  });
});

describe("toLocalDateTime", () => {
  it("is the inverse of toInstant, to the minute", () => {
    expect(toLocalDateTime("2026-12-23T02:15:42.123Z", "America/Argentina/Buenos_Aires")).toEqual({ date: "2026-12-22", time: "23:15" });
    expect(toInstant("2026-12-22", "23:15", "America/Argentina/Buenos_Aires")).toBe("2026-12-23T02:15:00Z");
  });
});

describe("display", () => {
  it("shows an instant in the ledger's timezone and a local date as it is", () => {
    expect(formatInstant("2026-12-23T02:15:42Z", "America/Argentina/Buenos_Aires")).toBe("Dec 22, 2026, 23:15");
    expect(formatInstant("2026-12-23T03:05:00Z", "America/Argentina/Buenos_Aires")).toBe("Dec 23, 2026, 00:05");
    expect(formatLocalDate("2026-01-05")).toBe("Jan 5, 2026");
  });
});

describe("addDays", () => {
  it("crosses months and leap days", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("days and months", () => {
  it("knows a real calendar day, and takes a year being typed for no date", () => {
    expect(isLocalDate("2028-02-29")).toBe(true);
    for (const text of ["2026-02-29", "0202-01-01", "2026-1-1", ""]) expect(isLocalDate(text)).toBe(false);
  });

  it("ends a day at its last millisecond, however long the day is", () => {
    expect(endOfDay("2026-12-23", "America/Argentina/Buenos_Aires")).toBe("2026-12-24T02:59:59.999Z");
    expect(endOfDay("2026-03-08", NEW_YORK)).toBe("2026-03-09T03:59:59.999Z");
  });

  it("names a month", () => {
    expect(formatMonth("2026-01")).toBe("Jan 2026");
  });
});
