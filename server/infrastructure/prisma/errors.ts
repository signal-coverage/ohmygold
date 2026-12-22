import { ApplicationError, ConcurrencyError } from "@/server/application/errors";

/** A statement was rejected by a database constraint or trigger (the schema doing its job). */
export class StoreConstraintError extends ApplicationError {
  constructor(
    readonly sqlState: string,
    readonly constraint: string | undefined,
    readonly table: string | undefined,
    message: string,
  ) {
    super("STORE_CONSTRAINT", message);
  }
}

export interface SqlErrorInfo {
  sqlState: string;
  constraint?: string;
  table?: string;
  message: string;
}

/**
 * Finds the `SqlQueryError` inside whatever Prisma threw. A failure at COMMIT (a deferred trigger, serialization)
 * arrives wrapped in `RUNTIME.TRANSACTION_COMMIT_FAILED` with the SQL error as its `cause`.
 */
export function findSqlError(error: unknown): SqlErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current && typeof current === "object"; depth++) {
    const e = current as { kind?: unknown; sqlState?: unknown; constraint?: unknown; table?: unknown; message?: unknown; cause?: unknown };
    if (e.kind === "sql_query" && typeof e.sqlState === "string") {
      return {
        sqlState: e.sqlState,
        message: typeof e.message === "string" ? e.message : e.sqlState,
        ...(typeof e.constraint === "string" && { constraint: e.constraint }),
        ...(typeof e.table === "string" && { table: e.table }),
      };
    }
    current = e.cause;
  }
  return undefined;
}

const RETRYABLE = new Set(["40P01", "40001"]);

/** Deadlock and serialization failures are transient: the whole unit of work can run again. */
export function isRetryable(error: unknown): boolean {
  const sql = findSqlError(error);
  return sql !== undefined && RETRYABLE.has(sql.sqlState);
}

/** Application errors pass through; SQL errors become `StoreConstraintError` (or `ConcurrencyError`); the rest is untouched. */
export function mapStoreError(error: unknown): unknown {
  if (error instanceof ApplicationError) return error;
  const sql = findSqlError(error);
  if (!sql) return error;
  if (RETRYABLE.has(sql.sqlState)) return new ConcurrencyError(`the database aborted the transaction (${sql.sqlState}): ${sql.message}`);
  return new StoreConstraintError(sql.sqlState, sql.constraint, sql.table, sql.message);
}
