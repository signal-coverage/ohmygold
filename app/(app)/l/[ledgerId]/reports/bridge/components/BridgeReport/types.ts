import type { RouterOutputs } from "@/lib/trpc/client";

export type Bridge = RouterOutputs["report"]["bridge"];

export interface BridgeReportProps {
  bridge: Bridge;
}

/** `PARTIAL`: it holds in the functional currency, but the figures shown leave something out. `UNKNOWN`: a holding was not valued, so the API could not tell. */
export type Reconciliation = "HOLDS" | "PARTIAL" | "BROKEN" | "UNKNOWN";
