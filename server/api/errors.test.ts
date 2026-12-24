import { describe, expect, it, vi } from "vitest";
import {
  AccountNotFoundError,
  ConcurrencyError,
  ForbiddenError,
  IdempotencyConflictError,
  LedgerNotFoundError,
  NotAMemberError,
  OperationNotFoundError,
  OutOfOrderLotActivityError,
  StoreInvariantError,
  ApplicationError,
  CategoryInUseError,
  CategoryNotFoundError,
  ValidationError,
} from "@/server/application/errors";
import { toTrpcError } from "@/server/api/errors";
import { AmountPrecisionError, LedgerArchivedError, PeriodLockedError, RateNotFoundError, d } from "@/server/domain";
import { ARS } from "@/server/domain/testing/fixtures";
import { TRPCError } from "@trpc/server";

const silent = () => {};

describe("toTrpcError", () => {
  it.each([
    ["a validation error", new ValidationError(["name: no puede estar vacío"]), "BAD_REQUEST"],
    ["a domain input error", new AmountPrecisionError(d("1.234"), ARS), "BAD_REQUEST"],
    ["a user who is not a member", new NotAMemberError("u1", "l1"), "FORBIDDEN"],
    ["a viewer writing", new ForbiddenError("viewers cannot write"), "FORBIDDEN"],
    ["an unknown ledger", new LedgerNotFoundError("l1"), "NOT_FOUND"],
    ["an unknown operation", new OperationNotFoundError("o1"), "NOT_FOUND"],
    ["an unknown account", new AccountNotFoundError("a1"), "NOT_FOUND"],
    ["an unknown category", new CategoryNotFoundError(), "NOT_FOUND"],
    ["a category still in use", new CategoryInUseError("Comida", 2), "UNPROCESSABLE_CONTENT"],
    ["a reused idempotency key", new IdempotencyConflictError("k"), "CONFLICT"],
    ["a locked period", new PeriodLockedError("2026-03-01", "2026-03-31"), "UNPROCESSABLE_CONTENT"],
    ["an archived ledger", new LedgerArchivedError(), "UNPROCESSABLE_CONTENT"],
    ["a missing rate", new RateNotFoundError({ base: "USDC", quote: "ARS", at: new Date(), source: "MANUAL", maxAgeMs: 1 }), "UNPROCESSABLE_CONTENT"],
    ["out-of-order lot activity", new OutOfOrderLotActivityError("a1", "USDC", new Date()), "UNPROCESSABLE_CONTENT"],
  ])("maps %s", (_label, error, code) => {
    const mapped = toTrpcError(error, silent);
    expect(mapped).toBeInstanceOf(TRPCError);
    expect(mapped.code).toBe(code);
    expect(mapped.message).toBe(error.message);
  });

  it("keeps the stable code of the original error as the cause", () => {
    expect((toTrpcError(new LedgerNotFoundError("l1"), silent).cause as unknown as { code: string }).code).toBe("LEDGER_NOT_FOUND");
  });

  it("hides everything else behind a generic message and logs the original", () => {
    const log = vi.fn();
    const secret = new Error('connection to "postgres://user:hunter2@db.internal" failed');
    const mapped = toTrpcError(secret, log);
    expect(mapped.code).toBe("INTERNAL_SERVER_ERROR");
    expect(mapped.message).not.toContain("hunter2");
    expect(mapped.cause).toBeUndefined();
    expect(log).toHaveBeenCalledWith(secret);
  });

  it("treats a broken store invariant as an internal error, not a client error", () => {
    const mapped = toTrpcError(new StoreInvariantError("account has an unknown currency"), silent);
    expect(mapped.code).toBe("INTERNAL_SERVER_ERROR");
    expect(mapped.message).not.toContain("unknown currency");
  });

  it("tells the caller to retry on a concurrency failure without the database message", () => {
    const mapped = toTrpcError(new ConcurrencyError("the database aborted the transaction (40P01): deadlock detected on relation ledger_x"), silent);
    expect(mapped.code).toBe("CONFLICT");
    expect(mapped.message).not.toContain("relation");
    expect(mapped.message).toMatch(/inténtelo de nuevo/i);
  });

  it("treats a rejected statement as internal, never echoing the database message", () => {
    const log = vi.fn();
    const rejected = new (class extends ApplicationError {
      constructor() {
        super("STORE_CONSTRAINT", "numeric field overflow");
      }
    })();
    const mapped = toTrpcError(rejected, log);
    expect(mapped.code).toBe("INTERNAL_SERVER_ERROR");
    expect(mapped.message).not.toContain("overflow");
    expect(log).toHaveBeenCalledWith(rejected);
  });

  it("passes an error that is already a TRPCError through", () => {
    const own = new TRPCError({ code: "UNAUTHORIZED" });
    expect(toTrpcError(own, silent)).toBe(own);
  });
});
