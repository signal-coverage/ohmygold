import { RING_LENGTH } from "./consts";
import type { DonutArc } from "./types";

/** One arc per amount, in order. The amounts are only drawn here, so they may become numbers. */
export function donutArcs(amounts: readonly string[]): DonutArc[] {
  const sizes = amounts.map((amount) => Math.max(Number(amount), 0));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let offset = 0;
  return sizes.map((size) => {
    const length = total === 0 ? 0 : (size / total) * RING_LENGTH;
    const arc = { length, offset };
    offset += length;
    return arc;
  });
}
