import { describe, expect, it } from "vitest";
import { InvalidTimezoneError, defaultReversalDate, toLocalDate } from "@/server/domain/time/local-date";

const BA = "America/Argentina/Buenos_Aires";

describe("toLocalDate", () => {
  it("maps an instant before local midnight to the previous local day", () => {
    expect(toLocalDate(new Date("2026-03-01T02:30:00Z"), BA)).toBe("2026-02-28");
  });

  it("maps the first instant of the local day to that day", () => {
    expect(toLocalDate(new Date("2026-03-01T03:00:00Z"), BA)).toBe("2026-03-01");
  });

  it("rejects an unknown timezone", () => {
    expect(() => toLocalDate(new Date(), "Mars/Olympus")).toThrow(InvalidTimezoneError);
  });
});

describe("defaultReversalDate", () => {
  it("is today's local date", () => {
    expect(defaultReversalDate(new Date("2026-03-01T02:30:00Z"), BA)).toBe("2026-02-28");
  });
});
