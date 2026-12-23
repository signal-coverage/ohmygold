import type { Bridge, BridgeReportProps } from "../BridgeReport/types";

export type BridgeTableProps = BridgeReportProps;

export interface BridgeRow {
  id: "opening" | "closing" | keyof Bridge["lines"];
  name: string;
  /** Null when it could not be worked out. */
  value: string | null;
  /** A change shows its sign; a balance does not need to. */
  isChange: boolean;
  isIncomplete: boolean;
}
