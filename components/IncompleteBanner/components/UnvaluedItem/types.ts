import type { IncompleteBannerProps, UnvaluedLine } from "../../types";

export interface UnvaluedItemProps extends Pick<IncompleteBannerProps, "into"> {
  line: UnvaluedLine;
  /** What the amount belongs to. */
  name: string;
}
