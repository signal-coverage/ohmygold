import { useState } from "react";
import type { BelowZeroAccount } from "@/server/domain";

/** The accounts asked about, kept once answered: the dialog is still on screen while it closes. */
export function useLastRefused(accounts: BelowZeroAccount[] | undefined): BelowZeroAccount[] | undefined {
  const [last, setLast] = useState(accounts);
  if (accounts !== undefined && accounts !== last) setLast(accounts);
  return accounts ?? last;
}
