import { TREND_BOX } from "./consts";
import { LINE } from "./styles";
import type { TrendLineProps } from "./types";
import { trendPoints } from "./utils";

/** The shape of the last months. Decoration: this month's figure is written beside it. */
export function TrendLine({ amounts, className }: TrendLineProps) {
  return (
    <svg viewBox={`0 0 ${TREND_BOX.width} ${TREND_BOX.height}`} preserveAspectRatio="none" aria-hidden="true" className={`${LINE} ${className}`}>
      <polyline points={trendPoints(amounts, TREND_BOX)} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
