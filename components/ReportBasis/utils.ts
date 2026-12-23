import type { RatePolicy } from "./types";

const DAY_MS = 24 * 3600 * 1000;

export function ratesText({ rateSource, maxAgeMs }: RatePolicy): string {
  const days = Math.floor(maxAgeMs / DAY_MS);
  return `Los tipos de cambio provienen de "${rateSource}" y tienen como máximo ${days} ${days === 1 ? "día" : "días"} de antigüedad.`;
}
