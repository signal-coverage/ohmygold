import { DomainError } from "@/server/domain/errors";
import type { Account, PlannedPosting } from "@/server/domain/ledger/types";
import type { Currency } from "@/server/domain/money/money";

/** Version of the posting rules. Persisted with each operation so imports can pin or reject it. */
export const RULE_VERSION = 1;

export interface SystemAccounts {
  openingBalances: string;
  unreconciledDifference: string;
  fxClearing(currencyCode: string): string;
}

export interface PostingContext {
  /** Currency catalog by code; rules need the Currency of an account from its code. */
  currencies: ReadonlyMap<string, Currency>;
  accounts: ReadonlyMap<string, Account>;
  system: SystemAccounts;
  effectiveAt: Date;
}

export interface PlannedEntry {
  postings: PlannedPosting[];
}

export class InvalidOperationError extends DomainError {
  constructor(message: string) {
    super("OPERATION_INVALID", message);
  }
}
