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
    super("NOT_A_MEMBER", `el usuario ${userId} no es miembro del libro ${ledgerId}`);
  }
}

export class ForbiddenError extends ApplicationError {
  constructor(message: string) {
    super("FORBIDDEN", message);
  }
}

export class LedgerNotFoundError extends ApplicationError {
  constructor(ledgerId: string) {
    super("LEDGER_NOT_FOUND", `el libro ${ledgerId} no existe`);
  }
}

export class OperationNotFoundError extends ApplicationError {
  constructor(operationId: string) {
    super("OPERATION_NOT_FOUND", `la operación ${operationId} no existe en este libro`);
  }
}

export class CategoryNotFoundError extends ApplicationError {
  constructor() {
    super("CATEGORY_NOT_FOUND", "La categoría no existe o ya fue eliminada.");
  }
}

export class CategoryInUseError extends ApplicationError {
  constructor(name: string, movements: number) {
    const [count, pronoun] = movements === 1 ? ["1 movimiento", "Cámbiele"] : [`${movements} movimientos`, "Cámbieles"];
    super("CATEGORY_IN_USE", `La categoría «${name}» está en ${count}. ${pronoun} la categoría antes de eliminarla.`);
  }
}

/** A locked period refuses a new category as it refuses an entry, but there is no other date to pick for it. */
export class CategoryLockedError extends ApplicationError {
  constructor() {
    super("CATEGORY_LOCKED", "Este movimiento está en un período bloqueado, así que su categoría no se puede cambiar. Para cambiarla, un propietario tiene que reabrir el período en Configuración.");
  }
}

/** The idempotency key was already used for a different command. Maps to HTTP 409. */
export class IdempotencyConflictError extends ApplicationError {
  constructor(key: string) {
    super("IDEMPOTENCY_CONFLICT", `la clave de idempotencia "${key}" ya se usó con otra operación`);
  }
}

/** An opening balance is what an account held before anything recorded, so only one with no live movement takes it. */
export class AccountHasMovementsError extends ApplicationError {
  constructor(accountId: string) {
    super("ACCOUNT_HAS_MOVEMENTS", `la cuenta ${accountId} ya tiene movimientos y no admite un saldo inicial`);
  }
}

/** Lot activity must be chronological per account and currency (decision 9 of the plan). */
export class OutOfOrderLotActivityError extends ApplicationError {
  constructor(accountId: string, currency: string, latest: Date) {
    super(
      "LOT_ACTIVITY_OUT_OF_ORDER",
      `la cuenta ${accountId} ya tiene movimientos de lotes en ${currency} al ${latest.toISOString()}; anule las operaciones posteriores antes de registrar una anterior`,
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
    super("ACCOUNT_NOT_FOUND", `la cuenta ${accountId} no existe en este libro`);
  }
}
