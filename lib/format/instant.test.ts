import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, endOfDay, endOfRecordedDay, formatInstant, formatLocalDate, formatMonth, formatTimestamp, isLocalDate, nowLocal, toInstant, toLocalDateTime, wallClock } from "@/lib/format/instant";

afterEach(() => vi.useRealTimers());

/** An instant built from the machine's own clock face, so the test passes wherever it runs. */
const onTheWall = (hour: number, minute: number) => new Date(2026, 11, 23, hour, minute);

describe("toInstant", () => {
  it("sends exactly what was typed: an operation at 22:00 keeps that day", () => {
    expect(toInstant("2026-12-23", "22:00")).toBe("2026-12-23T22:00:00Z");
    expect(toInstant("2026-12-23", "00:00:30")).toBe("2026-12-23T00:00:30Z");
  });

  it.each([
    ["2026-02-30", "10:00"],
    ["2026-13-01", "10:00"],
    ["", "10:00"],
    ["2026-12-23", ""],
    ["2026-12-23", "25:00"],
    ["2026-12-23", "10"],
  ])("refuses %j %j", (date, time) => {
    expect(() => toInstant(date, time)).toThrow(RangeError);
  });
});

describe("toLocalDateTime", () => {
  it("reads back what was typed, to the minute", () => {
    expect(toLocalDateTime("2026-12-23T22:00:42.123Z")).toEqual({ date: "2026-12-23", time: "22:00" });
  });
});

describe("now", () => {
  it("is what the wall clock of this computer shows", () => {
    vi.useFakeTimers({ now: onTheWall(22, 0) });
    expect(nowLocal()).toEqual({ date: "2026-12-23", time: "22:00" });
    expect(wallClock()).toBe("2026-12-23T22:00:00.000Z");
  });
});

describe("display", () => {
  it("shows what was typed, and a day as it is", () => {
    expect(formatInstant("2026-12-23T22:00:00Z")).toBe("23 dic 2026, 22:00");
    expect(formatLocalDate("2026-01-05")).toBe("5 ene 2026");
  });

  it("shows a system timestamp on this computer's clock", () => {
    expect(formatTimestamp(onTheWall(22, 5).toISOString())).toBe("23 dic 2026, 22:05");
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

  it("ends a day of the books at its last millisecond", () => {
    expect(endOfDay("2026-12-23")).toBe("2026-12-23T23:59:59.999Z");
  });

  it("ends a day of recording when this computer's day ends", () => {
    expect(endOfRecordedDay("2026-12-23")).toBe(new Date(2026, 11, 23, 23, 59, 59, 999).toISOString());
  });

  it("names a month", () => {
    expect(formatMonth("2026-01")).toBe("ene 2026");
  });
});
