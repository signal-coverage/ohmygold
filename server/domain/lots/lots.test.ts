import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import {
  InsufficientLotsError,
  InvalidQuantityError,
  consumeFifo,
  newLot,
  peekFifoCost,
  restoreConsumptions,
  transferLots,
  type Lot,
} from "@/server/domain/lots/lots";
import { ARS, at } from "@/server/domain/testing/fixtures";

const LATE = at("2026-12-31T00:00:00Z");
const lot = (id: string, qty: string, cost: string, when: string, currency = "USDC", accountId = "bank-usdc"): Lot =>
  newLot({ id, accountId, currency, acquiredAt: at(when), qty: d(qty), costFunctional: d(cost), sourcePostingRef: `p-${id}` });

const view = (lots: readonly Lot[]) =>
  lots.map((l) => ({ id: l.id, qty: l.qtyRemaining.toString(), cost: l.costRemainingFunctional.toString() }));

describe("newLot", () => {
  it("derives the informational unit cost and starts full", () => {
    const l = lot("A", "100", "120000.00", "2026-01-01T00:00:00Z");
    expect(l.unitCostFunctional.toString()).toBe("1200");
    expect(l.qtyRemaining.toString()).toBe("100");
    expect(l.costRemainingFunctional.toString()).toBe("120000");
    expect(l.voided).toBe(false);
  });

  it("rejects a non-positive quantity", () => {
    expect(() => lot("A", "0", "10", "2026-01-01T00:00:00Z")).toThrow(InvalidQuantityError);
  });
});

describe("consumeFifo", () => {
  const A = lot("A", "100", "120000.00", "2026-01-01T00:00:00Z");
  const B = lot("B", "50", "62500.00", "2026-02-01T00:00:00Z");

  it("consumes oldest lots first and sums their cost", () => {
    const r = consumeFifo([B, A], "bank-usdc", "USDC", d("120"), ARS, LATE);
    expect(r.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([
      ["A", "100", "120000"],
      ["B", "20", "25000"],
    ]);
    expect(r.totalCost.toString()).toBe("145000");
    expect(view(r.lots)).toEqual([
      { id: "B", qty: "30", cost: "37500" },
      { id: "A", qty: "0", cost: "0" },
    ]);
  });

  it("never leaves a cent behind: partial then full consumption sums to the lot cost", () => {
    const third = lot("T", "3", "10.00", "2026-01-01T00:00:00Z");
    const first = consumeFifo([third], "bank-usdc", "USDC", d("1"), ARS, LATE);
    expect(first.totalCost.toString()).toBe("3.33");
    const second = consumeFifo(first.lots, "bank-usdc", "USDC", d("2"), ARS, LATE);
    expect(second.totalCost.toString()).toBe("6.67");
    expect(second.lots[0].costRemainingFunctional.isZero()).toBe(true);
  });

  it("rejects disposing of more than the lots hold and leaves lots untouched", () => {
    const lots = [A, B];
    expect(() => consumeFifo(lots, "bank-usdc", "USDC", d("151"), ARS, LATE)).toThrow(InsufficientLotsError);
    expect(view(lots)).toEqual([
      { id: "A", qty: "100", cost: "120000" },
      { id: "B", qty: "50", cost: "62500" },
    ]);
  });

  it("rejects a zero or negative quantity", () => {
    expect(() => consumeFifo([A], "bank-usdc", "USDC", d("0"), ARS, LATE)).toThrow(InvalidQuantityError);
    expect(() => consumeFifo([A], "bank-usdc", "USDC", d("-1"), ARS, LATE)).toThrow(InvalidQuantityError);
  });

  it("ignores lots acquired after the disposal date", () => {
    const later = lot("L", "100", "120000.00", "2026-03-10T00:00:00Z");
    const before = at("2026-03-01T00:00:00Z");
    expect(() => consumeFifo([later], "bank-usdc", "USDC", d("1"), ARS, before)).toThrow(InsufficientLotsError);
    expect(() => peekFifoCost([later], "bank-usdc", "USDC", d("1"), ARS, before)).toThrow(InsufficientLotsError);
    expect(consumeFifo([later], "bank-usdc", "USDC", d("1"), ARS, at("2026-03-10T00:00:00Z")).totalCost.toString()).toBe("1200");
  });

  it("skips voided lots and lots of other currencies", () => {
    const voided = { ...A, voided: true };
    const other = lot("U", "1000", "1000.00", "2025-01-01T00:00:00Z", "USD", "bank-usd");
    const r = consumeFifo([voided, other, B], "bank-usdc", "USDC", d("10"), ARS, LATE);
    expect(r.consumptions.map((c) => c.lotId)).toEqual(["B"]);
    expect(() => consumeFifo([voided], "bank-usdc", "USDC", d("1"), ARS, LATE)).toThrow(InsufficientLotsError);
  });
});

describe("per-account lots", () => {
  const main = lot("M", "100", "120000.00", "2026-01-01T00:00:00Z");
  const other = lot("O", "500", "600000.00", "2025-01-01T00:00:00Z", "USDC", "wallet-usdc-2");

  it("stores the holding account on the lot", () => {
    expect(main.accountId).toBe("bank-usdc");
  });

  it("consumes only the given account's lots even when another account holds older ones", () => {
    const r = consumeFifo([other, main], "bank-usdc", "USDC", d("10"), ARS, LATE);
    expect(r.consumptions.map((c) => c.lotId)).toEqual(["M"]);
    expect(view(r.lots)).toEqual([
      { id: "O", qty: "500", cost: "600000" },
      { id: "M", qty: "90", cost: "108000" },
    ]);
  });

  it("is insufficient when only another account holds enough", () => {
    expect(() => consumeFifo([other, main], "bank-usdc", "USDC", d("101"), ARS, LATE)).toThrow(InsufficientLotsError);
    expect(() => peekFifoCost([other], "bank-usdc", "USDC", d("1"), ARS, LATE)).toThrow(InsufficientLotsError);
  });
});

describe("peekFifoCost", () => {
  it("returns the cost without changing the lots", () => {
    const lots = [lot("A", "100", "120000.00", "2026-01-01T00:00:00Z")];
    expect(peekFifoCost(lots, "bank-usdc", "USDC", d("10"), ARS, LATE).toString()).toBe("12000");
    expect(view(lots)).toEqual([{ id: "A", qty: "100", cost: "120000" }]);
  });
});

describe("restoreConsumptions", () => {
  it("puts consumed quantity and cost back exactly", () => {
    const lots = [lot("A", "100", "120000.00", "2026-01-01T00:00:00Z"), lot("B", "50", "62500.00", "2026-02-01T00:00:00Z")];
    const r = consumeFifo(lots, "bank-usdc", "USDC", d("120"), ARS, LATE);
    expect(view(restoreConsumptions(r.lots, r.consumptions))).toEqual(view(lots));
  });
});

describe("transferLots", () => {
  const move = (lots: readonly Lot[], qty: string, when = LATE) =>
    transferLots(lots, {
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      currency: "USDC",
      qty: d(qty),
      functional: ARS,
      at: when,
      newId: (() => {
        let n = 0;
        return () => `T${++n}`;
      })(),
      sourcePostingRef: "posting#0",
    });

  it("moves part of a lot, keeping acquiredAt and cost, and the moved cost equals the source decrease", () => {
    const A = lot("A", "100", "120000.00", "2026-01-01T00:00:00Z");
    const r = move([A], "40");
    expect(view(r.lots)).toEqual([
      { id: "A", qty: "60", cost: "72000" },
      { id: "T1", qty: "40", cost: "48000" },
    ]);
    const moved = r.created[0];
    expect(moved.accountId).toBe("wallet-usdc-2");
    expect(moved.acquiredAt.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(moved.qtyInitial.toString()).toBe("40");
    expect(r.totalCost.toString()).toBe("48000");
    expect(r.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([["A", "40", "48000"]]);
  });

  it("never loses a cent across successive partial moves", () => {
    const third = lot("T", "3", "100.00", "2026-01-01T00:00:00Z");
    const first = move([third], "1");
    const second = move(first.lots, "2");
    const total = [...first.created, ...second.created].reduce((sum, l) => sum.plus(l.costRemainingFunctional), d("0"));
    expect(total.toString()).toBe("100");
    expect(second.lots.filter((l) => l.accountId === "bank-usdc").every((l) => l.costRemainingFunctional.isZero())).toBe(true);
  });

  it("splits a move across lots, one destination lot per source lot, oldest first", () => {
    const A = lot("A", "10", "10000.00", "2026-01-01T00:00:00Z");
    const B = lot("B", "10", "12000.00", "2026-02-01T00:00:00Z");
    const r = move([B, A], "15");
    expect(r.created.map((l) => [l.qtyInitial.toString(), l.costRemainingFunctional.toString(), l.acquiredAt.toISOString().slice(0, 10)])).toEqual([
      ["10", "10000", "2026-01-01"],
      ["5", "6000", "2026-02-01"],
    ]);
  });

  it("cannot move a lot acquired after the transfer date", () => {
    const later = lot("L", "10", "12000.00", "2026-03-10T00:00:00Z");
    expect(() => move([later], "1", at("2026-03-01T00:00:00Z"))).toThrow(InsufficientLotsError);
  });

  it("later spending from the destination follows the original acquisition order", () => {
    const old = lot("OLD", "10", "10000.00", "2026-01-01T00:00:00Z");
    const native = lot("NEW", "10", "12000.00", "2026-02-01T00:00:00Z", "USDC", "wallet-usdc-2");
    const moved = move([old, native], "10", at("2026-03-01T00:00:00Z"));
    const spend = consumeFifo(moved.lots, "wallet-usdc-2", "USDC", d("5"), ARS, LATE);
    expect(spend.consumptions.map((c) => c.lotId)).toEqual(["T1"]);
    expect(spend.totalCost.toString()).toBe("5000");
  });

  it("a moved lot keeps its acquisition date but cannot be spent before the transfer arrived", () => {
    const old = lot("OLD", "10", "10000.00", "2026-01-01T00:00:00Z");
    const moved = move([old], "10", at("2026-03-01T00:00:00Z"));
    const dest = moved.created[0];
    expect(dest.acquiredAt.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(dest.heldSince.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(() => consumeFifo(moved.lots, "wallet-usdc-2", "USDC", d("5"), ARS, at("2026-02-01T00:00:00Z"))).toThrow(InsufficientLotsError);
    expect(consumeFifo(moved.lots, "wallet-usdc-2", "USDC", d("5"), ARS, at("2026-03-01T00:00:00Z")).consumptions).toHaveLength(1);
  });

  it("cannot move a moved lot back in time before it arrived", () => {
    const old = lot("OLD", "10", "10000.00", "2026-01-01T00:00:00Z");
    const first = move([old], "10", at("2026-03-01T00:00:00Z"));
    expect(() =>
      transferLots(first.lots, {
        fromAccountId: "wallet-usdc-2",
        toAccountId: "bank-usdc",
        currency: "USDC",
        qty: d("1"),
        functional: ARS,
        at: at("2026-02-01T00:00:00Z"),
        newId: () => "X",
        sourcePostingRef: "posting#0",
      }),
    ).toThrow(InsufficientLotsError);
  });

  it("a freshly acquired lot is held since its acquisition date", () => {
    expect(lot("N", "1", "1.00", "2026-05-05T00:00:00Z").heldSince.toISOString()).toBe("2026-05-05T00:00:00.000Z");
  });

  it("is insufficient when the source account holds less, however much others hold", () => {
    const other = lot("O", "500", "600000.00", "2025-01-01T00:00:00Z", "USDC", "wallet-usdc-2");
    expect(() => move([other], "1")).toThrow(InsufficientLotsError);
  });
});
