import type { Bridge, Reconciliation } from "./types";

/** `reconciles` is false both when the identity fails and when a missing value left it unchecked. Only the second has no unrealized figure. */
export function reconciliationOf({ reconciles, complete, lines }: Bridge): Reconciliation {
  if (reconciles) return complete ? "HOLDS" : "PARTIAL";
  return lines.unrealizedFxChange === null ? "UNKNOWN" : "BROKEN";
}
