import { describe, expect, it } from "vitest";
import { newLot, type Lot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { planTransfer } from "@/server/domain/rules/transfer";
import { InsufficientBalanceError, InvalidOperationError } from "@/server/domain/rules/types";
import { USD, USDC, at, makeContext } from "@/server/domain/testing/fixtures";

const lot = (id: string, qty: string, cost: string, when: string): Lot =>
  newLot({ accountId: "bank-usdc", id, currency: "USDC", acquiredAt: at(when), qty: d(qty), costFunctional: d(cost), sourcePostingRef: "p" });

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planTransfer", () => {
  it("moves a foreign amount at carrying cost without touching lots or rates", () => {
    const { ctx, rateCalls } = makeContext({ lots: [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")] });
    const entry = planTransfer(ctx, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("100", USDC) });
    expect(show(entry.postings)).toEqual([
      ["wallet-usdc-2", "100", "120000"],
      ["bank-usdc", "-100", "-120000"],
    ]);
    expect(entry.consumptions).toEqual([]);
    expect(entry.lotsAfter[0].qtyRemaining.toString()).toBe("1000");
    expect(rateCalls).toEqual([]);
  });

  it("consumes the fee first and values the transfer from the next lots", () => {
    const lots = [lot("A", "10", "10000.00", "2026-01-01T00:00:00Z"), lot("B", "1000", "1200000.00", "2026-02-01T00:00:00Z")];
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" }, lots });
    const entry = planTransfer(ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: Money.of("100", USDC),
      fee: { amount: Money.of("1", USDC), expenseAccountId: "expense-fees" },
    });
    const by = (id: string) => entry.postings.filter((p) => p.accountId === id);
    expect(by("expense-fees").map((p) => p.functionalAmount.toString())).toEqual(["1250"]);
    expect(by("sys-fx-gain").map((p) => p.functionalAmount.toString())).toEqual(["-250"]);
    expect(by("wallet-usdc-2").map((p) => p.functionalAmount.toString())).toEqual(["118200"]);
    expect(entry.consumptions.map((c) => [c.lotId, c.qty.toString(), c.costFunctional.toString()])).toEqual([["A", "1", "1000"]]);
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

  it("rejects moving more than the source account holds, fee included", () => {
    const lots = [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")];
    const empty = makeContext({ lots, balances: { "bank-usdc": "0" } }).ctx;
    expect(() => planTransfer(empty, { fromAccountId: "bank-usdc", toAccountId: "wallet-usdc-2", amount: Money.of("1", USDC) })).toThrow(InsufficientBalanceError);
    const tight = makeContext({ lots, rates: { "USDC/ARS": "1200" }, balances: { "bank-usdc": "100" } }).ctx;
    expect(() =>
      planTransfer(tight, {
        fromAccountId: "bank-usdc",
        toAccountId: "wallet-usdc-2",
        amount: Money.of("100", USDC),
        fee: { amount: Money.of("1", USDC), expenseAccountId: "expense-fees" },
      }),
    ).toThrow(InsufficientBalanceError);
  });

  it("rejects a fee in a currency other than the transferred one", () => {
    const { ctx } = makeContext({ lots: [lot("A", "1000", "1200000.00", "2026-01-01T00:00:00Z")] });
    expect(() =>
      planTransfer(ctx, {
        fromAccountId: "bank-usdc",
        toAccountId: "wallet-usdc-2",
        amount: Money.of("10", USDC),
        fee: { amount: Money.of("1", USD), expenseAccountId: "expense-fees" },
      }),
    ).toThrow(InvalidOperationError);
  });
});
