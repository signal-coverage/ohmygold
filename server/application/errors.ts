/** Base of every failure the application layer raises. `code` is stable and safe to route on. */
export class ApplicationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** A command or input failed validation. Lists every issue, not just the first. */
export class ValidationError extends ApplicationError {
  constructor(readonly issues: readonly string[]) {
    super("VALIDATION", issues.join("; "));
  }
}

export class NotAMemberError extends ApplicationError {
  constructor(userId: string, ledgerId: string) {
    super("NOT_A_MEMBER", `user ${userId} is not a member of ledger ${ledgerId}`);
  }
}

export class ForbiddenError extends ApplicationError {
  constructor(message: string) {
    super("FORBIDDEN", message);
  }
}

export class LedgerNotFoundError extends ApplicationError {
  constructor(ledgerId: string) {
    super("LEDGER_NOT_FOUND", `ledger ${ledgerId} does not exist`);
  }
}

export class OperationNotFoundError extends ApplicationError {
  constructor(operationId: string) {
    super("OPERATION_NOT_FOUND", `operation ${operationId} does not exist in this ledger`);
  }
}

/** The idempotency key was already used for a different command. Maps to HTTP 409. */
export class IdempotencyConflictError extends ApplicationError {
  constructor(key: string) {
    super("IDEMPOTENCY_CONFLICT", `idempotency key "${key}" was already used with a different command`);
  }
}

/** Lot activity must be chronological per account and currency (decision 9 of the plan). */
export class OutOfOrderLotActivityError extends ApplicationError {
  constructor(accountId: string, currency: string, latest: Date) {
    super(
      "LOT_ACTIVITY_OUT_OF_ORDER",
      `account ${accountId} already has ${currency} lot activity at ${latest.toISOString()}; reverse the later operations before posting an earlier one`,
    );
  }
}

/** A deadlock or serialization failure persisted after every retry. */
export class ConcurrencyError extends ApplicationError {
  constructor(message: string) {
    super("CONCURRENCY", message);
  }
}

/** The store returned data that breaks an invariant the schema should have prevented. */
export class StoreInvariantError extends ApplicationError {
  constructor(message: string) {
    super("STORE_INVARIANT", message);
  }
}

export class AccountNotFoundError extends ApplicationError {
  constructor(accountId: string) {
    super("ACCOUNT_NOT_FOUND", `account ${accountId} does not exist in this ledger`);
  }
}
