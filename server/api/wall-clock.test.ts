import { describe, expect, it } from "vitest";
import { withWallClock } from "@/server/api/wall-clock";

const clock = { now: () => new Date("2026-03-11T01:00:00.000Z"), wallNow: () => new Date("2026-03-11T01:00:00.000Z") };

describe("withWallClock", () => {
  it("takes the caller's wall clock as now for the books, and keeps the system clock", () => {
    const own = withWallClock(clock, "2026-03-10T22:00:00.000Z");
    expect(own.wallNow().toISOString()).toBe("2026-03-10T22:00:00.000Z");
    expect(own.now().toISOString()).toBe("2026-03-11T01:00:00.000Z");
  });

  it.each([null, "", "yesterday", "2026-03-09T01:00:00.000Z", "2026-03-12T01:00:00.000Z"])("ignores %j: no clock on earth shows it now", (header) => {
    expect(withWallClock(clock, header).wallNow().toISOString()).toBe("2026-03-11T01:00:00.000Z");
  });
});
