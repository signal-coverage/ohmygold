import type { Outcome } from "../../types";

export interface ImportResultProps {
  outcome: Outcome;
  /** The ledger that was created. */
  ledgerId: string;
  onRestart: () => void;
}
