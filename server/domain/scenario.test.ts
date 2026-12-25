import { describe, expect, it } from "vitest";
import {
  Money,
  checkIntegrity,
  computeBalances,
  planConversion,
  planExpense,
  planIncome,
  planReversal,
  type PlannedEntry,
  type PostedEntry,
} from "@/server/domain";
import { ARS, LEDGER_ID, USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";


/** A tiny in-memory ledger that applies planned entries the way the persistence layer will. */
class Harness {
  entries: PostedEntry[] = [];

  private apply(id: string, planned: PlannedEntry, when: string, extra: Partial<Parameters<typeof postEntry>[1]> = {}) {
    this.entries.push(postEntry(planned, { id, seq: this.entries.length + 1, effectiveAt: at(when), ...extra }));
  }

  salary() {
    this.apply(
      "E1",
      planIncome(makeContext(), { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }] }),
      "2026-03-10T12:00:00Z",
    );
  }

  convert() {
    this.apply(
      "E2",
      planConversion(makeContext(), { fromAccountId: "bank-usdc", toAccountId: "bank-usd", from: Money.of("1000", USDC), to: Money.of("998", USD) }),
      "2026-03-10T13:00:00Z",
    );
  }

  spend() {
    this.apply(
      "E3",
      planExpense(makeContext(), { assetAccountId: "bank-usd", lines: [{ accountId: "expense-food", amount: Money.of("100", USD) }] }),
      "2026-03-10T14:00:00Z",
    );
  }

  reverse(entryId: string, now: string) {
    const original = this.entries.find((e) => e.id === entryId) as PostedEntry;
    const plan = planReversal({
      original,
      originalIsReversal: original.kind === "REVERSAL",
      alreadyReversed: this.entries.some((e) => e.reversesEntryId === entryId),
      now: at(now),
      ledgerStatus: "ACTIVE",
      accounts: makeAccounts(),
    });
    this.apply(`R-${entryId}`, { postings: plan.mirror }, now, { kind: "REVERSAL", reversesEntryId: entryId });
  }

  integrity() {
    return checkIntegrity({ ledgerId: LEDGER_ID, functional: ARS, accounts: [...makeAccounts().values()], entries: this.entries, assertions: [] });
  }

  balance(accountId: string) {
    return computeBalances(this.entries).get(accountId)?.native.toString() ?? "0";
  }
}

describe("salary in USDC, conversion, expense in USD, and unwinding", () => {
  it("keeps every invariant at every step", () => {
    const h = new Harness();

    h.salary();
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toBe("1000");

    h.convert();
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toBe("0");
    expect(h.balance("bank-usd")).toBe("998");

    h.spend();
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usd")).toBe("898");

    // The salary was converted away since: annulling it still goes through, and the account ends below zero.
    h.reverse("E1", "2026-03-11T12:00:00Z");
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toBe("-1000");

    h.reverse("E2", "2026-03-11T13:00:00Z");
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toBe("0");
    expect(h.balance("bank-usd")).toBe("-100");

    h.reverse("E3", "2026-03-11T14:00:00Z");
    expect(h.integrity()).toEqual([]);
    for (const account of makeAccounts().keys()) expect(h.balance(account)).toBe("0");
  });
});
