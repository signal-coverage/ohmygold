import { DomainError } from "@/server/domain/errors";
import type { Account, PlannedPosting } from "@/server/domain/ledger/types";
import type { Lot, LotConsumption } from "@/server/domain/lots/lots";
import type { Decimal } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { RateSnapshot } from "@/server/domain/rates/rates";

/** Version of the posting rules. Persisted with each operation so imports can pin or reject it. */
export const RULE_VERSION = 1;

export interface SystemAccounts {
  openingBalances: string;
  realizedFxGain: string;
  realizedFxLoss: string;
  rounding: string;
  unreconciledDifference: string;
  fees: string;
  fxClearing(currencyCode: string): string;
}

export interface PostingContext {
  functional: Currency;
  /** Currency catalog by code; rules need the Currency of an account from its code. */
  currencies: ReadonlyMap<string, Currency>;
  accounts: ReadonlyMap<string, Account>;
  system: SystemAccounts;
  lots: readonly Lot[];
  /**
   * Native balance per account as of the entry. Lots are ledger-wide, so this is what stops an account from
   * being overdrawn in a non-functional currency. Missing accounts count as zero.
   */
  balances: ReadonlyMap<string, Decimal>;
  /** Throws RateNotFoundError or StaleRateError (R5). Base and quote are currency codes. */
  resolveRate(query: { base: string; quote: string }): RateSnapshot;
  newId(): string;
  effectiveAt: Date;
}

export interface PlannedEntry {
  postings: PlannedPosting[];
  lotsCreated: Lot[];
  consumptions: LotConsumption[];
  /** The context lots after applying this entry (created lots appended, consumed lots reduced). */
  lotsAfter: Lot[];
}

export class InvalidOperationError extends DomainError {
  constructor(message: string) {
    super("OPERATION_INVALID", message);
  }
}

export class InsufficientBalanceError extends DomainError {
  constructor(accountId: string, wanted: Decimal, available: Decimal) {
    super("BALANCE_INSUFFICIENT", `Account ${accountId} holds ${available.toString()}, cannot take ${wanted.toString()}`);
  }
}
