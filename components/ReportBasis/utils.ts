import type { RatePolicy } from "./types";

const DAY_MS = 24 * 3600 * 1000;

export function ratesText({ rateSource, maxAgeMs }: RatePolicy): string {
  const days = Math.floor(maxAgeMs / DAY_MS);
  return `Rates come from "${rateSource}" and are at most ${days} ${days === 1 ? "day" : "days"} old.`;
}
