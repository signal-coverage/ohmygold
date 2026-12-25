import { describe, expect, it } from "vitest";
import { AccountClosedError, LedgerArchivedError, PeriodLockedError } from "@/server/domain/guards/postable";
import type { Account } from "@/server/domain/ledger/types";
import { Money } from "@/server/domain/money/money";
import { AlreadyReversedError, CannotReverseReversalError, ReversalDateError, planReversal, type ReversalInput } from "@/server/domain/reversal/reverse";
import { planConversion } from "@/server/domain/rules/conversion";
import { USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";

const conversion = () =>
  planConversion(makeContext(), { fromAccountId: "bank-usdc", toAccountId: "bank-usd", from: Money.of("1000", USDC), to: Money.of("998", USD) });

function inputFor(over: Partial<ReversalInput> = {}): ReversalInput {
  return {
    original: postEntry(conversion(), { id: "E1", seq: 1, effectiveAt: at("2026-03-10T12:00:00Z") }),
    originalIsReversal: false,
    alreadyReversed: false,
    now: at("2026-03-15T15:00:00Z"),
    ledgerStatus: "ACTIVE",
    accounts: makeAccounts(),
    ...over,
  };
}

describe("planReversal", () => {
  it("mirrors every posting exactly, keeping the original rate snapshots", () => {
    const input = inputFor();
    const plan = planReversal(input);
    expect(plan.mirror).toHaveLength(input.original.postings.length);
    plan.mirror.forEach((m, i) => {
      const o = input.original.postings[i];
      expect(m.accountId).toBe(o.accountId);
      expect(m.amount.plus(o.amount).isZero()).toBe(true);
      expect(m.functionalAmount.plus(o.functionalAmount).isZero()).toBe(true);
      expect(m.rate).toBe(o.rate);
    });
  });

  it("dates the mirror today by default, not at the original date", () => {
    const plan = planReversal(inputFor());
    expect(plan.effectiveDate).toBe("2026-03-15");
    expect(plan.effectiveAt).toEqual(at("2026-03-15T15:00:00Z"));
  });

  it("rejects an explicit date before the original, which would leave the mirror without its original in between", () => {
    expect(() => planReversal(inputFor({ requestedEffectiveAt: at("2026-03-10T11:59:59Z") }))).toThrow(ReversalDateError);
    expect(planReversal(inputFor({ requestedEffectiveAt: at("2026-03-10T12:00:00Z") })).effectiveAt).toEqual(at("2026-03-10T12:00:00Z"));
  });

  it("rejects an explicit date in the future, where the original would stay in effect while shown as reversed", () => {
    expect(() => planReversal(inputFor({ requestedEffectiveAt: at("2026-03-15T15:00:01Z") }))).toThrow(ReversalDateError);
    expect(planReversal(inputFor({ requestedEffectiveAt: at("2026-03-15T15:00:00Z") })).effectiveAt).toEqual(at("2026-03-15T15:00:00Z"));
  });

  it("dates the mirror at the original's own instant when the original is future-dated", () => {
    const plan = planReversal(inputFor({ now: at("2026-03-01T15:00:00Z") }));
    expect(plan.effectiveAt).toEqual(at("2026-03-10T12:00:00Z"));
  });

  it("rejects explicit backdating into a locked period", () => {
    expect(() => planReversal(inputFor({ requestedEffectiveAt: at("2026-03-11T15:00:00Z"), lockedThrough: "2026-03-12" }))).toThrow(PeriodLockedError);
  });

  it("allows a posting to be reversed only once, and never a reversal", () => {
    expect(() => planReversal(inputFor({ alreadyReversed: true }))).toThrow(AlreadyReversedError);
    expect(() => planReversal(inputFor({ originalIsReversal: true }))).toThrow(CannotReverseReversalError);
  });

  it("rejects a mirror into a closed account and into an archived ledger", () => {
    const accounts = makeAccounts();
    const bank = accounts.get("bank-usdc") as Account;
    accounts.set("bank-usdc", { ...bank, status: "CLOSED" });
    expect(() => planReversal(inputFor({ accounts }))).toThrow(AccountClosedError);
    expect(() => planReversal(inputFor({ ledgerStatus: "ARCHIVED" }))).toThrow(LedgerArchivedError);
  });
});
