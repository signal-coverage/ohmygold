// Public surface of the domain layer. Everything else under server/domain is internal.
export { DomainError } from "@/server/domain/errors";

export { Decimal, InvalidDecimalError, d, roundHalfEven, type DecimalInput } from "@/server/domain/money/decimal";
export { AmountPrecisionError, CurrencyMismatchError, Money, type Currency } from "@/server/domain/money/money";

export { InvalidTimezoneError, defaultReversalDate, endOfLocalDate, toLocalDate } from "@/server/domain/time/local-date";
export {
  AccountClosedError,
  BeforeAccountOpenError,
  LedgerArchivedError,
  PeriodLockedError,
  assertPostable,
  type PostableInput,
} from "@/server/domain/guards/postable";

export {
  InvalidRateError,
  RateNotFoundError,
  StaleRateError,
  identityRate,
  lookupRate,
  overrideRate,
  type ExchangeRate,
  type RateOrigin,
  type RateQuery,
  type RateSnapshot,
} from "@/server/domain/rates/rates";

export type { Account, AccountKind, PlannedPosting, PostedEntry, PostedPosting } from "@/server/domain/ledger/types";
export { valuePosting } from "@/server/domain/ledger/valuation";
export {
  AccountCurrencyMismatchError,
  CurrencyNettingError,
  UnbalancedEntryError,
  UnknownAccountError,
  balanceEntry,
  type BalanceOptions,
} from "@/server/domain/ledger/balance-entry";

export {
  InsufficientLotsError,
  InvalidQuantityError,
  LotNotFoundError,
  consumeFifo,
  newLot,
  peekFifoCost,
  restoreConsumptions,
  type Lot,
  type LotConsumption,
  type LotTake,
} from "@/server/domain/lots/lots";

export {
  InvalidOperationError,
  RULE_VERSION,
  type PlannedEntry,
  type PostingContext,
  type SystemAccounts,
} from "@/server/domain/rules/types";
export { planOpeningBalance, type OpeningCost } from "@/server/domain/rules/opening-balance";
export { planIncome } from "@/server/domain/rules/income";
export { planExpense } from "@/server/domain/rules/expense";
export { planTransfer } from "@/server/domain/rules/transfer";
export { planConversion } from "@/server/domain/rules/conversion";
export { planAdjustment } from "@/server/domain/rules/adjustment";

export {
  AlreadyReversedError,
  CannotReverseReversalError,
  LotInUseError,
  ReversalDateError,
  planReversal,
  type ReversalInput,
  type ReversalPlan,
} from "@/server/domain/reversal/reverse";

export {
  GENESIS_HASH,
  canonicalJson,
  chainHash,
  verifyChain,
  type AuditRow,
} from "@/server/domain/audit/chain";

export { computeBalances } from "@/server/domain/integrity/balances";
export {
  checkIntegrity,
  type IntegrityCode,
  type IntegrityFinding,
  type IntegritySnapshot,
} from "@/server/domain/integrity/check";

export * from "@/server/domain/reports";
