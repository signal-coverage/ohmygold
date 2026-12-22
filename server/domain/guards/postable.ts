import { DomainError } from "@/server/domain/errors";
import { toLocalDate } from "@/server/domain/time/local-date";

export class LedgerArchivedError extends DomainError {
  constructor() {
    super("LEDGER_ARCHIVED", "The ledger is archived and read-only");
  }
}

export class PeriodLockedError extends DomainError {
  constructor(effectiveDate: string, lockedThrough: string) {
    super("PERIOD_LOCKED", `${effectiveDate} is on or before the lock date ${lockedThrough}`);
  }
}

export class AccountClosedError extends DomainError {
  constructor(accountId: string) {
    super("ACCOUNT_CLOSED", `Account ${accountId} is closed`);
  }
}

export class BeforeAccountOpenError extends DomainError {
  constructor(accountId: string, effectiveDate: string, openedAt: string) {
    super("BEFORE_ACCOUNT_OPEN", `${effectiveDate} is before account ${accountId} opened on ${openedAt}`);
  }
}

export interface PostableInput {
  effectiveAt: Date;
  timezone: string;
  ledgerStatus: "ACTIVE" | "ARCHIVED";
  lockedThrough?: string;
  accounts: readonly { id: string; status: "OPEN" | "CLOSED"; openedAt: string }[];
  isReversalMirror: boolean;
}

/** R9, R12, R13, R17: checks whether an entry may be posted and derives its local effective date. */
export function assertPostable(input: PostableInput): { effectiveDate: string } {
  if (input.ledgerStatus === "ARCHIVED") throw new LedgerArchivedError();
  const effectiveDate = toLocalDate(input.effectiveAt, input.timezone);
  if (input.lockedThrough !== undefined && effectiveDate <= input.lockedThrough) {
    throw new PeriodLockedError(effectiveDate, input.lockedThrough);
  }
  for (const account of input.accounts) {
    if (account.status === "CLOSED") throw new AccountClosedError(account.id);
    if (!input.isReversalMirror && effectiveDate < account.openedAt) {
      throw new BeforeAccountOpenError(account.id, effectiveDate, account.openedAt);
    }
  }
  return { effectiveDate };
}
