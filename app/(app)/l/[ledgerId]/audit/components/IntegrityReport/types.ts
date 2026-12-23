import type { Account } from "@/lib/accounts/types";
import type { IntegrityCheck } from "@/lib/integrity/findings";

export interface IntegrityReportProps {
  report: IntegrityCheck;
  /** The instant it was read. */
  checkedAt: string;
  accounts: readonly Account[];
}
