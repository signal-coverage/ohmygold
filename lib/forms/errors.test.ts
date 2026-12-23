import { describe, expect, it } from "vitest";
import { appCodeOf, submitErrorMessage } from "@/lib/forms/errors";
import { apiError } from "@/lib/testing/apiError";

const rejected = (appCode: string, message: string) => apiError(message, { code: "UNPROCESSABLE_CONTENT", appCode });
const ID = "33333333-3333-4333-8333-333333333333";

describe("submitErrorMessage", () => {
  it.each([
    ["LOT_IN_USE", `Lot ${ID} was already consumed by a later operation`, /later operation.*Reverse that/],
    ["LOTS_INSUFFICIENT", `Cannot dispose of 5 USD from account ${ID}: its lots hold only 3`, /does not hold that much/],
    ["LOT_ACTIVITY_OUT_OF_ORDER", `account ${ID} already has USD lot activity at 2026-12-01T00:00:00.000Z`, /later date/],
    ["ACCOUNT_CLOSED", `Account ${ID} is closed`, /closed/],
    ["BEFORE_ACCOUNT_OPEN", `2026-01-01 is before account ${ID} opened on 2026-02-01`, /before one of the accounts was opened/],
    ["IDEMPOTENCY_CONFLICT", `idempotency key "${ID}" was already used with a different command`, /earlier attempt was already saved/],
    ["ALREADY_REVERSED", `Entry ${ID} has already been reversed`, /already been reversed/],
    ["RATE_NOT_FOUND", "No manual rate for USD/ARS at or before 2026-12-01T00:00:00.000Z", /no exchange rate/i],
    ["RATE_STALE", "Latest manual rate for USD/ARS is from 2026-01-01T00:00:00.000Z, older than allowed", /too old/],
  ])("explains %s without ids or machine dates", (code, raw, expected) => {
    const message = submitErrorMessage(rejected(code, raw));
    expect(message).toMatch(expected);
    expect(message).not.toContain(ID);
    expect(message).not.toMatch(/T\d\d:/);
  });

  it("keeps the dates of a locked period", () => {
    expect(submitErrorMessage(rejected("PERIOD_LOCKED", "2026-11-05 is on or before the lock date 2026-11-30"))).toBe(
      "That date is in a locked period: 2026-11-05 is on or before the lock date 2026-11-30. Choose a later date.",
    );
  });

  it("drops the field paths of a validation message", () => {
    expect(submitErrorMessage(rejected("VALIDATION", "accountId: the account still holds 10 USD (12000 functional); empty it before closing"))).toBe(
      "The account still holds 10 USD (12000 functional); empty it before closing",
    );
    expect(submitErrorMessage(rejected("VALIDATION", "lines.0.amount: must be greater than zero; description: too long"))).toBe("Must be greater than zero; too long");
  });

  it("shows any other rejection as the server wrote it", () => {
    expect(submitErrorMessage(rejected("OPERATION_INVALID", "A transfer needs two different accounts"))).toBe("A transfer needs two different accounts");
  });
});

describe("appCodeOf", () => {
  it("reads the application's code from a rejection and nothing from other errors", () => {
    expect(appCodeOf(rejected("RATE_STALE", "x"))).toBe("RATE_STALE");
    expect(appCodeOf(new Error("x"))).toBeUndefined();
    expect(appCodeOf("x")).toBeUndefined();
  });
});
