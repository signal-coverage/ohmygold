import { describe, expect, it } from "vitest";
import { InsufficientLotsError, newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planAdjustment } from "@/server/domain/rules/adjustment";
import { InvalidOperationError } from "@/server/domain/rules/types";
import { ARS, USDC, at, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const lotA = (): Lot =>
  newLot({ accountId: "bank-usdc", id: "A", currency: "USDC", acquiredAt: at("2026-01-01T00:00:00Z"), qty: d("1000"), costFunctional: d("1200000.00"), sourcePostingRef: "p" });

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planAdjustment", () => {
  it("increases an asset against Unreconciled Difference at spot and creates a lot", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const entry = planAdjustment(ctx, { accountId: "bank-usdc", direction: "INCREASE", amount: Money.of("10", USDC), reason: "statement difference" });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "10", "12000"],
      ["sys-unreconciled", "-10", "-12000"],
    ]);
    expect(entry.lotsCreated.map((l) => l.qtyInitial.toString())).toEqual(["10"]);
  });

  it("decreases at carrying cost and never realizes FX, even if spot differs", () => {
    const { ctx, rateCalls } = makeContext({ rates: { "USDC/ARS": "1300" }, lots: [lotA()] });
    const entry = planAdjustment(ctx, { accountId: "bank-usdc", direction: "DECREASE", amount: Money.of("10", USDC), reason: "charge not recorded" });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "-10", "-12000"],
      ["sys-unreconciled", "10", "12000"],
    ]);
    expect(entry.consumptions).toHaveLength(1);
    expect(rateCalls).toEqual([]);
  });

  it("adjusts a functional account without lots or rates", () => {
    const { ctx, rateCalls } = makeContext();
    const entry = planAdjustment(ctx, { accountId: "bank-ars", direction: "DECREASE", amount: Money.of("50", ARS), reason: "cash count" });
    expect(show(entry.postings)).toEqual([
      ["bank-ars", "-50", "-50"],
      ["sys-unreconciled", "50", "50"],
    ]);
    expect(rateCalls).toEqual([]);
  });

  it("requires a reason", () => {
    const { ctx } = makeContext();
    expect(() => planAdjustment(ctx, { accountId: "bank-ars", direction: "INCREASE", amount: Money.of("1", ARS), reason: "  " })).toThrow(InvalidOperationError);
  });

  it("rejects decreasing below what the lots hold", () => {
    const { ctx } = makeContext({ lots: [lotA()] });
    expect(() =>
      planAdjustment(ctx, { accountId: "bank-usdc", direction: "DECREASE", amount: Money.of("1001", USDC), reason: "x" }),
    ).toThrow(InsufficientLotsError);
  });

  it("only adjusts asset accounts", () => {
    const { ctx } = makeContext();
    expect(() =>
      planAdjustment(ctx, { accountId: "income-salary", direction: "INCREASE", amount: Money.of("1", ARS), reason: "x" }),
    ).toThrow(InvalidOperationError);
  });

  it("rejects decreasing an account below zero even when other accounts hold the currency", () => {
    const lots = [
      makeLot({ id: "B", accountId: "bank-usdc", qty: "5", cost: "6000.00", when: "2026-01-01T00:00:00Z" }),
      makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "995", cost: "1194000.00", when: "2026-01-01T00:00:00Z" }),
    ];
    const { ctx } = makeContext({ lots });
    expect(() =>
      planAdjustment(ctx, { accountId: "bank-usdc", direction: "DECREASE", amount: Money.of("10", USDC), reason: "x" }),
    ).toThrow(InsufficientLotsError);
  });
});

describe("planAdjustment per-account lots", () => {
  it("creates the increase lot in the adjusted account", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const entry = planAdjustment(ctx, { accountId: "wallet-usdc-2", direction: "INCREASE", amount: Money.of("5", USDC), reason: "found" });
    expect(entry.lotsCreated.map((l) => l.accountId)).toEqual(["wallet-usdc-2"]);
  });

  it("a decrease consumes only that account's lots", () => {
    const lots = [
      makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "500", cost: "500000.00", when: "2025-01-01T00:00:00Z" }),
      makeLot({ id: "B", accountId: "bank-usdc", qty: "500", cost: "600000.00", when: "2026-01-01T00:00:00Z" }),
    ];
    const { ctx } = makeContext({ lots });
    const entry = planAdjustment(ctx, { accountId: "bank-usdc", direction: "DECREASE", amount: Money.of("5", USDC), reason: "lost" });
    expect(entry.consumptions.map((c) => c.lotId)).toEqual(["B"]);
  });
});
