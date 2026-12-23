import type { Clock } from "@/server/application/ports";

/** The request header with the caller's wall clock, written as if UTC: `2026-03-10T22:00:00.000Z`. */
export const WALL_CLOCK_HEADER = "x-wall-clock";

/** The furthest any wall clock on earth is from UTC (-12 to +14 hours), with room for a computer that runs off. */
const MAX_DRIFT_MS = 15 * 3600 * 1000;

/**
 * The books have no timezone, so only the caller knows what "now" reads on their wall. A missing or impossible value
 * leaves the system clock in place.
 */
export function withWallClock(clock: Clock, header: string | null): Clock {
  const offset = header ? Date.parse(header) - clock.now().getTime() : Number.NaN;
  if (!(Math.abs(offset) <= MAX_DRIFT_MS)) return clock;
  return { now: () => clock.now(), wallNow: () => new Date(clock.now().getTime() + offset) };
}
