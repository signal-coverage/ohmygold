export interface TrendBox {
  width: number;
  height: number;
  /** Room left above and below the line. */
  inset: number;
}

export interface TrendLineProps {
  /** Oldest first. */
  amounts: readonly string[];
  /** Gives the line its colour. */
  className: string;
}
