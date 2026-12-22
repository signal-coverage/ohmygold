import { describe, expect, it } from "vitest";
import {
  LotInUseError,
  Money,
  d,
  checkIntegrity,
  computeBalances,
  planConversion,
  planExpense,
  planIncome,
  planReversal,
  type Lot,
  type PlannedEntry,
  type PostedEntry,
} from "@/server/domain";
import { ARS, LEDGER_ID, USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";

const TZ = "America/Argentina/Buenos_Aires";

/** A tiny in-memory ledger that applies planned entries the way the persistence layer will. */
class Harness {
  lots: Lot[] = [];
  entries: PostedEntry[] = [];
  private plans = new Map<string, PlannedEntry>();
  private step = 0;

  private ctx(rates: Record<string, string>) {
    const balances = Object.fromEntries([...computeBalances(this.entries)].map(([id, b]) => [id, b.native.toString()]));
    return makeContext({ rates, lots: this.lots, balances, idPrefix: `s${++this.step}` }).ctx;
  }

  private apply(id: string, planned: PlannedEntry, when: string, extra: Partial<Parameters<typeof postEntry>[1]> = {}) {
    this.entries.push(postEntry(planned, { id, seq: this.entries.length + 1, effectiveAt: at(when), ...extra }));
    this.plans.set(id, planned);
    this.lots = planned.lotsAfter;
    return planned;
  }

  salary() {
    return this.apply(
      "E1",
      planIncome(this.ctx({ "USDC/ARS": "1200" }), { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }] }),
      "2026-03-10T12:00:00Z",
    );
  }

  convert() {
    return this.apply(
      "E2",
      planConversion(this.ctx({}), {
        fromAccountId: "bank-usdc",
        toAccountId: "bank-usd",
        from: Money.of("1000", USDC),
        to: Money.of("998", USD),
        executedFunctional: Money.of("1250000.00", ARS),
      }),
      "2026-03-10T13:00:00Z",
    );
  }

  spend() {
    return this.apply(
      "E3",
      planExpense(this.ctx({ "USD/ARS": "1300" }), { assetAccountId: "bank-usd", lines: [{ accountId: "expense-food", amount: Money.of("100", USD) }] }),
      "2026-03-10T14:00:00Z",
    );
  }

  reverse(entryId: string, now: string) {
    const original = this.entries.find((e) => e.id === entryId) as PostedEntry;
    const planned = this.plans.get(entryId) as PlannedEntry;
    const plan = planReversal({
      original,
      originalIsReversal: original.kind === "REVERSAL",
      alreadyReversed: this.entries.some((e) => e.reversesEntryId === entryId),
      consumptionsByOriginal: planned.consumptions,
      lotsCreatedByOriginal: planned.lotsCreated.map((l) => l.id),
      lots: this.lots,
      functionalCode: "ARS",
      balances: new Map([...computeBalances(this.entries)].map(([id, b]) => [id, b.native])),
      now: at(now),
      timezone: TZ,
      ledgerStatus: "ACTIVE",
      accounts: makeAccounts(),
    });
    const mirror: PlannedEntry = { postings: plan.mirror, lotsCreated: [], consumptions: [], lotsAfter: plan.lotsAfter };
    this.apply(`R-${entryId}`, mirror, now, { kind: "REVERSAL", reversesEntryId: entryId });
  }

  integrity() {
    return checkIntegrity({ ledgerId: LEDGER_ID, functional: ARS, accounts: [...makeAccounts().values()], entries: this.entries, assertions: [] });
  }

  balance(accountId: string) {
    const b = computeBalances(this.entries).get(accountId);
    return [b?.native.toString() ?? "0", b?.functional.toString() ?? "0"];
  }

  lotQty(currency: string) {
    return this.lots.filter((l) => l.currency === currency && !l.voided).reduce((s, l) => s.plus(l.qtyRemaining), d("0")).toString();
  }
}

describe("salary in USDC, conversion, expense in USD, and unwinding", () => {
  it("keeps every invariant at every step", () => {
    const h = new Harness();

    h.salary();
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toEqual(["1000", "1200000"]);

    h.convert();
    expect(h.integrity()).toEqual([]);
    expect(h.balance("bank-usdc")).toEqual(["0", "0"]);
    expect(h.balance("sys-fx-gain")).toEqual(["-50000", "-50000"]);

    const spent = h.spend();
    expect(h.integrity()).toEqual([]);
    expect(spent.postings.find((p) => p.accountId === "sys-fx-gain")?.functionalAmount.toString()).toBe("-4749.5");
    expect(h.lotQty("USD")).toBe("898");

    h.reverse("E3", "2026-03-11T12:00:00Z");
    expect(h.integrity()).toEqual([]);
    expect(h.lotQty("USD")).toBe("998");
    expect(h.balance("expense-food")).toEqual(["0", "0"]);

    expect(() => h.reverse("E1", "2026-03-11T13:00:00Z")).toThrow(LotInUseError);

    h.reverse("E2", "2026-03-11T14:00:00Z");
    expect(h.integrity()).toEqual([]);
    expect(h.lotQty("USDC")).toBe("1000");

    h.reverse("E1", "2026-03-11T15:00:00Z");
    expect(h.integrity()).toEqual([]);
    for (const account of makeAccounts().keys()) expect(h.balance(account)).toEqual(["0", "0"]);
    expect(h.lots.every((l) => l.voided || l.qtyRemaining.isZero())).toBe(true);
  });
});
