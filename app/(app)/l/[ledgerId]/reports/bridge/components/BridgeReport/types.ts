import type { RouterOutputs } from "@/lib/trpc/client";

export type Bridge = RouterOutputs["report"]["bridge"];

export interface BridgeReportProps {
  bridge: Bridge;
}

/** `UNKNOWN`: a holding was not valued, so the API could not tell. */
export type Reconciliation = "HOLDS" | "BROKEN" | "UNKNOWN";
