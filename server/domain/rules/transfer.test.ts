import { describe, expect, it } from "vitest";
import { InsufficientLotsError, newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planTransfer } from "@/server/domain/rules/transfer";
import { InvalidOperationError } from "@/server/domain/rules/types";
import { ARS, USDC, at, makeContext } from "@/server/domain/testing/fixtures";

const lot = (id: string, qty: string, cost: string, when: string): Lot =>
  newLot({ accountId: "bank-usdc", id, currency: "USDC", acquiredAt: at(when), qty: d(qty), costFunctional: d(cost), sourcePostingRef: "p" });

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planTransfer", () => {
  it("creates nothing and consumes nothing for the functional currency", () => {
    const { ctx } = makeContext();
    const entry = planTransfer(ctx, { fromAccountId: "bank-ars", toAccountId: "wallet-ars", amount: Money.of("100", ARS) });
    expect(entry.lotsCreated).toEqual([]);
    expect(entry.consumptions).toEqual([]);
  });

  it("moves lots between accounts so the destination can later spend them", () => {
    const { ctx } = makeContext({ lots: [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")] });
    const entry = planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("400", USDC) });
    expect(entry.lotsAfter.filter((l) => l.accountId === "wallet-usdc-2").reduce((s, l) => s.plus(l.qtyRemaining), d("0")).toString()).toBe("400");
    expect(entry.lotsAfter.filter((l) => l.accountId === "bank-usdc").reduce((s, l) => s.plus(l.qtyRemaining), d("0")).toString()).toBe("600");
  });

  it("moves a foreign amount at carrying cost without touching lots or rates", () => {
    const { ctx, rateCalls } = makeContext({ lots: [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")] });
    const entry = planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("100", USDC) });
    expect(show(entry.postings)).toEqual([
      ["wallet-usdc-2", "100", "120000"],
      ["bank-usdc", "-100", "-120000"],
    ]);
    expect(entry.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([["A", "100", "120000"]]);
    expect(entry.lotsCreated.map((l) => [l.accountId, l.qtyInitial.toString(), l.costRemainingFunctional.toString()])).toEqual([
      ["wallet-usdc-2", "100", "120000"],
    ]);
    expect(entry.lotsAfter.find((l) => l.id === "A")?.qtyRemaining.toString()).toBe("900");
    expect(rateCalls).toEqual([]);
  });

  it("takes lots oldest first and keeps the cost of each in the destination", () => {
    const lots = [lot("A", "10", "10000.00", "2026-01-01T00:00:00Z"), lot("B", "1000", "1200000.00", "2026-02-01T00:00:00Z")];
    const { ctx } = makeContext({ lots });
    const entry = planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("100", USDC) });
    expect(entry.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([
      ["A", "10", "10000"],
      ["B", "90", "108000"],
    ]);
    expect(entry.lotsCreated.map((l) => [l.accountId, l.qtyInitial.toString(), l.costRemainingFunctional.toString()])).toEqual([
      ["wallet-usdc-2", "10", "10000"],
      ["wallet-usdc-2", "90", "108000"],
    ]);
  });

  it("rejects a transfer to the same account", () => {
    const { ctx } = makeContext();
    expect(() => planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "bank-usdc", amount: Money.of("1", USDC) })).toThrow(InvalidOperationError);
  });

  it("rejects accounts of different currencies", () => {
    const { ctx } = makeContext();
    expect(() => planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "bank-usd", amount: Money.of("1", USDC) })).toThrow(InvalidOperationError);
  });

  it("never lets a transfer touch an income or expense account", () => {
    const { ctx } = makeContext();
    expect(() => planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "expense-food", amount: Money.of("1", USDC) })).toThrow(InvalidOperationError);
    expect(() => planTransfer(ctx, { fromAccountId: "income-salary", toAccountId: "bank-usdc", amount: Money.of("1", USDC) })).toThrow(InvalidOperationError);
  });

  it("rejects moving more than the source account holds", () => {
    const elsewhere = [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")];
    const empty = makeContext({ lots: elsewhere }).ctx;
    expect(() => planTransfer(empty, { fromAccountId: "wallet-usdc-2", toAccountId: "bank-usdc", amount: Money.of("1", USDC) })).toThrow(InsufficientLotsError);
    const tight = makeContext({ lots: [lot("T", "100", "120000.00", "2026-01-01T00:00:00Z")] }).ctx;
    expect(() => planTransfer(tight, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("101", USDC) })).toThrow(InsufficientLotsError);
  });
});
