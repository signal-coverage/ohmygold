import { describe, expect, it } from "vitest";
import {
  ApplicationError,
  ConcurrencyError,
  ForbiddenError,
  IdempotencyConflictError,
  LedgerNotFoundError,
  NotAMemberError,
  OperationNotFoundError,
  OutOfOrderLotActivityError,
  StoreInvariantError,
  ValidationError,
} from "@/server/application/errors";

describe("application errors", () => {
  const cases: [new (...args: never[]) => ApplicationError, ApplicationError, string][] = [
    [ValidationError, new ValidationError(["a is required", "b must be positive"]), "VALIDATION"],
    [NotAMemberError, new NotAMemberError("u1", "L1"), "NOT_A_MEMBER"],
    [ForbiddenError, new ForbiddenError("VIEWER cannot write"), "FORBIDDEN"],
    [LedgerNotFoundError, new LedgerNotFoundError("L1"), "LEDGER_NOT_FOUND"],
    [OperationNotFoundError, new OperationNotFoundError("op-1"), "OPERATION_NOT_FOUND"],
    [IdempotencyConflictError, new IdempotencyConflictError("key-1"), "IDEMPOTENCY_CONFLICT"],
    [OutOfOrderLotActivityError, new OutOfOrderLotActivityError("acc-1", "USDC", new Date("2026-03-01T00:00:00Z")), "LOT_ACTIVITY_OUT_OF_ORDER"],
    [ConcurrencyError, new ConcurrencyError("gave up after 3 attempts"), "CONCURRENCY"],
    [StoreInvariantError, new StoreInvariantError("seq went backwards"), "STORE_INVARIANT"],
  ];

  it.each(cases)("%o carries its stable code and is an ApplicationError", (_ctor, error, code) => {
    expect(error).toBeInstanceOf(ApplicationError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe(code);
    expect(error.name).toBe(error.constructor.name);
    expect(error.message.length).toBeGreaterThan(0);
  });

  it("lists every validation issue in the message and exposes them", () => {
    const error = new ValidationError(["a is required", "b must be positive"]);
    expect(error.issues).toEqual(["a is required", "b must be positive"]);
    expect(error.message).toContain("a is required");
    expect(error.message).toContain("b must be positive");
  });
});
