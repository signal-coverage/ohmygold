import { describe, expect, it } from "vitest";
import {
  ApplicationError,
  BalanceBelowZeroError,
  ConcurrencyError,
  ForbiddenError,
  IdempotencyConflictError,
  LedgerNotFoundError,
  NotAMemberError,
  OperationNotFoundError,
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
    [ConcurrencyError, new ConcurrencyError("gave up after 3 attempts"), "CONCURRENCY"],
    [StoreInvariantError, new StoreInvariantError("seq went backwards"), "STORE_INVARIANT"],
    [BalanceBelowZeroError, new BalanceBelowZeroError([{ accountId: "a1", name: "Efectivo", currency: "ARS", current: "1000", resulting: "-500" }]), "BALANCE_BELOW_ZERO"],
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
