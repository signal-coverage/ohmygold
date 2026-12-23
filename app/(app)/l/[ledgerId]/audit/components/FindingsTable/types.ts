import type { Account } from "@/lib/accounts/types";
import type { Scaled } from "@/lib/forms/checker";
import type { Finding } from "@/lib/integrity/findings";

export interface FindingsTableProps {
  findings: readonly Finding[];
  accounts: readonly Account[];
}

export interface FindingRow {
  key: string;
  finding: Finding;
  /** The account's name, its id when it is not known, or "None". */
  account: string;
  currency: Scaled | undefined;
}
