import type { Decimal } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { RateSnapshot } from "@/server/domain/rates/rates";

export type AccountKind = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";

export interface Account {
  id: string;
  ledgerId: string;
  kind: AccountKind;
  name: string;
  /** Currency code; required for ASSET and LIABILITY (one currency per account). */
  currency?: string;
  status: "OPEN" | "CLOSED";
  /** Local date, YYYY-MM-DD. */
  openedAt: string;
  isSystem: boolean;
}

/** A posting before persistence. Debits are positive, credits negative. */
export interface PlannedPosting {
  accountId: string;
  currency: Currency;
  amount: Decimal;
  functionalAmount: Decimal;
  rate: RateSnapshot;
}

export interface PostedPosting extends PlannedPosting {
  id: string;
}

export interface PostedEntry {
  id: string;
  ledgerId: string;
  operationId: string;
  seq: number;
  effectiveAt: Date;
  kind: "POSTING" | "REVERSAL";
  reversesEntryId?: string;
  postings: PostedPosting[];
}
