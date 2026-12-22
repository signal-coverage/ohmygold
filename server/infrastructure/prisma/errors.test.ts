import { describe, expect, it } from "vitest";
import { ConcurrencyError, ForbiddenError } from "@/server/application/errors";
import { StoreConstraintError, findSqlError, isRetryable, mapStoreError } from "@/server/infrastructure/prisma/errors";

const sqlError = (sqlState: string, extra: Record<string, unknown> = {}) => ({ kind: "sql_query", name: "SqlQueryError", sqlState, message: `sql ${sqlState}`, ...extra });
/** How Prisma reports a failure at COMMIT: a runtime error whose cause is the SQL error. */
const atCommit = (cause: unknown) => Object.assign(new Error("Transaction commit failed"), { code: "RUNTIME.TRANSACTION_COMMIT_FAILED", cause });

describe("findSqlError", () => {
  it("finds a SQL error thrown directly", () => {
    expect(findSqlError(sqlError("23505", { constraint: "operation_key", table: "operation" }))).toMatchObject({ sqlState: "23505", constraint: "operation_key", table: "operation" });
  });

  it("finds a SQL error wrapped by a commit failure", () => {
    expect(findSqlError(atCommit(sqlError("23514")))?.sqlState).toBe("23514");
  });

  it("finds nothing in other errors", () => {
    expect(findSqlError(new Error("boom"))).toBeUndefined();
    expect(findSqlError("text")).toBeUndefined();
    expect(findSqlError(undefined)).toBeUndefined();
    expect(findSqlError(new ForbiddenError("no"))).toBeUndefined();
  });
});

describe("isRetryable", () => {
  it.each(["40P01", "40001"])("retries %s, direct or at commit", (state) => {
    expect(isRetryable(sqlError(state))).toBe(true);
    expect(isRetryable(atCommit(sqlError(state)))).toBe(true);
  });

  it("does not retry constraint violations or other errors", () => {
    expect(isRetryable(sqlError("23505"))).toBe(false);
    expect(isRetryable(new Error("40001"))).toBe(false);
  });
});

describe("mapStoreError", () => {
  it("leaves application errors untouched", () => {
    const original = new ForbiddenError("no");
    expect(mapStoreError(original)).toBe(original);
  });

  it("turns a SQL error into a StoreConstraintError that keeps sqlState, constraint and table", () => {
    const mapped = mapStoreError(atCommit(sqlError("23514", { constraint: "c", table: "journal_entry" })));
    expect(mapped).toBeInstanceOf(StoreConstraintError);
    expect(mapped).toMatchObject({ code: "STORE_CONSTRAINT", sqlState: "23514", constraint: "c", table: "journal_entry" });
  });

  it("turns a serialization failure into a ConcurrencyError", () => {
    expect(mapStoreError(sqlError("40001"))).toBeInstanceOf(ConcurrencyError);
  });

  it("passes unknown errors through", () => {
    const original = new Error("boom");
    expect(mapStoreError(original)).toBe(original);
  });
});
