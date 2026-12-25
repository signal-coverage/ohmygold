import type { TrendBox } from "./types";

/**
 * The `points` of a polyline over the amounts, oldest first, from zero at the bottom to the largest at the top. The amounts
 * are only drawn here, so they may become numbers.
 */
export function trendPoints(amounts: readonly string[], { width, height, inset }: TrendBox): string {
  const sizes = amounts.map((amount) => Math.max(Number(amount), 0));
  if (sizes.length === 0) return "";
  // One point draws nothing, so a single amount is a line across.
  const points = sizes.length === 1 ? [...sizes, ...sizes] : sizes;
  const max = Math.max(...points);
  const drawable = height - 2 * inset;
  return points
    .map((size, i) => `${(i * width) / (points.length - 1)},${height - inset - (max === 0 ? 0 : (size / max) * drawable)}`)
    .join(" ");
}
