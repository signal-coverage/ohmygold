import { describe, expect, it } from "vitest";
import {
  AccountClosedError,
  BeforeAccountOpenError,
  LedgerArchivedError,
  PeriodLockedError,
  assertPostable,
} from "@/server/domain/guards/postable";

const base = {
  effectiveAt: new Date("2026-02-01T15:00:00Z"),
  timezone: "America/Argentina/Buenos_Aires",
  ledgerStatus: "ACTIVE" as const,
  accounts: [{ id: "a1", status: "OPEN" as const, openedAt: "2026-01-01" }],
  isReversalMirror: false,
};

describe("assertPostable", () => {
  it("returns the local effective date when everything is allowed", () => {
    expect(assertPostable(base)).toEqual({ effectiveDate: "2026-02-01" });
  });

  it("rejects a date on or before lockedThrough", () => {
    expect(() => assertPostable({ ...base, lockedThrough: "2026-02-01" })).toThrow(PeriodLockedError);
    expect(() => assertPostable({ ...base, lockedThrough: "2026-01-31" })).not.toThrow();
  });

  it("rejects a closed account, even for a reversal mirror", () => {
    const accounts = [{ id: "a1", status: "CLOSED" as const, openedAt: "2026-01-01" }];
    expect(() => assertPostable({ ...base, accounts })).toThrow(AccountClosedError);
    expect(() => assertPostable({ ...base, accounts, isReversalMirror: true })).toThrow(AccountClosedError);
  });

  it("rejects a date before the account was opened, except for reversal mirrors", () => {
    const accounts = [{ id: "a1", status: "OPEN" as const, openedAt: "2026-03-01" }];
    expect(() => assertPostable({ ...base, accounts })).toThrow(BeforeAccountOpenError);
    expect(() => assertPostable({ ...base, accounts, isReversalMirror: true })).not.toThrow();
  });

  it("rejects an archived ledger", () => {
    expect(() => assertPostable({ ...base, ledgerStatus: "ARCHIVED" })).toThrow(LedgerArchivedError);
  });
});
