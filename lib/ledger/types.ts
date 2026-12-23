import type { RouterOutputs } from "@/lib/trpc/client";

export type LedgerOverview = RouterOutputs["ledger"]["overview"];
export type Role = LedgerOverview["role"];

export interface CurrentLedger {
  ledgerId: string;
  role: Role;
  ledger: LedgerOverview["ledger"];
  /** The caller's own reporting currency. */
  displayCurrency: string;
  /** Every currency of the ledger, with the scale amounts are validated against. */
  currencies: LedgerOverview["currencies"];
  isArchived: boolean;
  /** Whether to offer writes at all. The server decides again on every request. */
  canWrite: boolean;
  /** Why writes are off, in words; pass it to `Button`'s `disabledReason`. Absent when `canWrite`. */
  readOnlyReason?: string;
}
