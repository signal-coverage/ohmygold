import { DomainError } from "@/server/domain/errors";
import { dateOf } from "@/server/domain/time/local-date";

export class LedgerArchivedError extends DomainError {
  constructor() {
    super("LEDGER_ARCHIVED", "El libro está archivado y es de solo lectura");
  }
}

export class PeriodLockedError extends DomainError {
  constructor(effectiveDate: string, lockedThrough: string) {
    super("PERIOD_LOCKED", `${effectiveDate} es igual o anterior a la fecha de bloqueo ${lockedThrough}`);
  }
}

export class AccountClosedError extends DomainError {
  constructor(accountId: string) {
    super("ACCOUNT_CLOSED", `La cuenta ${accountId} está cerrada`);
  }
}

export class BeforeAccountOpenError extends DomainError {
  constructor(accountId: string, effectiveDate: string, openedAt: string) {
    super("BEFORE_ACCOUNT_OPEN", `${effectiveDate} es anterior a la apertura de la cuenta ${accountId}, el ${openedAt}`);
  }
}

export interface PostableInput {
  effectiveAt: Date;
  ledgerStatus: "ACTIVE" | "ARCHIVED";
  lockedThrough?: string;
  accounts: readonly { id: string; status: "OPEN" | "CLOSED"; openedAt: string }[];
  isReversalMirror: boolean;
}

/** R9, R12, R13, R17: checks whether an entry may be posted and derives its effective date. */
export function assertPostable(input: PostableInput): { effectiveDate: string } {
  if (input.ledgerStatus === "ARCHIVED") throw new LedgerArchivedError();
  const effectiveDate = dateOf(input.effectiveAt);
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
