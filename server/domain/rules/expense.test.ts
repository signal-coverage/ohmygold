import { describe, expect, it } from "vitest";
import { InsufficientBalanceError } from "@/server/domain/rules/types";
import { InsufficientLotsError, newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planExpense } from "@/server/domain/rules/expense";
import { ARS, USDC, at, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const lotA = (): Lot =>
  newLot({ accountId: "bank-usdc", id: "A", currency: "USDC", acquiredAt: at("2026-01-01T00:00:00Z"), qty: d("1000"), costFunctional: d("1200000.00"), sourcePostingRef: "p" });

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planExpense", () => {
  it("credits the asset at carrying cost and books a realized FX gain when spot is higher", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" }, lots: [lotA()] });
    const entry = planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("100", USDC) }] });
    expect(show(entry.postings)).toEqual([
      ["expense-food", "100", "125000"],
      ["bank-usdc", "-100", "-120000"],
      ["sys-fx-gain", "-5000", "-5000"],
    ]);
    expect(entry.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([["A", "100", "120000"]]);
    expect(entry.lotsAfter[0].qtyRemaining.toString()).toBe("900");
  });

  it("books a realized FX loss when spot is lower than cost", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1100" }, lots: [lotA()] });
    const entry = planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("100", USDC) }] });
    expect(show(entry.postings)).toEqual([
      ["expense-food", "100", "110000"],
      ["bank-usdc", "-100", "-120000"],
      ["sys-fx-loss", "10000", "10000"],
    ]);
  });

  it("emits no FX posting when spot equals cost", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: [lotA()] });
    const entry = planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("100", USDC) }] });
    expect(entry.postings.map((p) => p.accountId)).toEqual(["expense-food", "bank-usdc"]);
  });

  it("needs no rate and no FX for a functional-currency asset", () => {
    const { ctx, rateCalls } = makeContext();
    const entry = planExpense(ctx, { assetAccountId: "bank-ars", lines: [{ accountId: "expense-food", amount: Money.of("500", ARS) }] });
    expect(show(entry.postings)).toEqual([
      ["expense-food", "500", "500"],
      ["bank-ars", "-500", "-500"],
    ]);
    expect(entry.consumptions).toEqual([]);
    expect(rateCalls).toEqual([]);
  });

  it("credits the asset once for split lines", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: [lotA()] });
    const entry = planExpense(ctx, {
      assetAccountId: "bank-usdc",
      lines: [
        { accountId: "expense-food", amount: Money.of("60", USDC) },
        { accountId: "expense-taxes", amount: Money.of("40", USDC) },
      ],
    });
    expect(show(entry.postings)).toEqual([
      ["expense-food", "60", "72000"],
      ["expense-taxes", "40", "48000"],
      ["bank-usdc", "-100", "-120000"],
    ]);
  });

  it("rejects spending more than the lots hold", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: [lotA()] });
    expect(() =>
      planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("1001", USDC) }] }),
    ).toThrow(InsufficientLotsError);
  });

  it("cannot consume a lot acquired after the expense date", () => {
    const later = newLot({ accountId: "bank-usdc", id: "L", currency: "USDC", acquiredAt: at("2026-03-10T00:00:00Z"), qty: d("1000"), costFunctional: d("1200000.00"), sourcePostingRef: "p" });
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: [later], effectiveAt: at("2026-03-01T12:00:00Z") });
    expect(() =>
      planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("10", USDC) }] }),
    ).toThrow(InsufficientLotsError);
  });

  it("rejects spending from an account that does not hold the amount, even if other accounts do", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots: [lotA()], balances: { "wallet-usdc-2": "1000", "bank-usdc": "0" } });
    expect(() =>
      planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("500", USDC) }] }),
    ).toThrow(InsufficientBalanceError);
  });
});

describe("planExpense per-account lots", () => {
  it("consumes only the paying account's lots", () => {
    const lots = [
      makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "500", cost: "500000.00", when: "2025-01-01T00:00:00Z" }),
      makeLot({ id: "B", accountId: "bank-usdc", qty: "500", cost: "600000.00", when: "2026-01-01T00:00:00Z" }),
    ];
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots });
    const entry = planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("10", USDC) }] });
    expect(entry.consumptions.map((c) => c.lotId)).toEqual(["B"]);
  });

  it("is insufficient when only another account holds the units", () => {
    const lots = [makeLot({ id: "W", accountId: "wallet-usdc-2", qty: "500", cost: "500000.00", when: "2025-01-01T00:00:00Z" })];
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" }, lots, balances: { "bank-usdc": "500" } });
    expect(() =>
      planExpense(ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: Money.of("10", USDC) }] }),
    ).toThrow(InsufficientLotsError);
  });
});
