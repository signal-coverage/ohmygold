import { describe, expect, it } from "vitest";
import { AmountPrecisionError, Money } from "@/server/domain/money/money";
import { planOpeningBalance } from "@/server/domain/rules/opening-balance";
import { InvalidOperationError } from "@/server/domain/rules/types";
import { ARS, USD, USDC, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planOpeningBalance", () => {
  it("debits a foreign asset at its explicit cost and creates a lot", () => {
    const { ctx } = makeContext();
    const entry = planOpeningBalance(ctx, {
      accountId: "bank-usdc",
      amount: Money.of("1000", USDC),
      cost: { kind: "EXPLICIT", functional: Money.of("1200000.00", ARS) },
    });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "1000", "1200000"],
      ["sys-opening", "-1000", "-1200000"],
    ]);
    expect(entry.lotsCreated).toHaveLength(1);
    expect(entry.lotsCreated[0].qtyInitial.toString()).toBe("1000");
    expect(entry.lotsCreated[0].unitCostFunctional.toString()).toBe("1200");
    expect(entry.lotsAfter).toHaveLength(1);
  });

  it("requires a functional cost for a non-functional currency (R21)", () => {
    const { ctx } = makeContext();
    expect(() => planOpeningBalance(ctx, { accountId: "bank-usdc", amount: Money.of("1000", USDC) })).toThrow(InvalidOperationError);
  });

  it("values an assumed-at-market opening balance at the spot rate", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1250" } });
    const entry = planOpeningBalance(ctx, {
      accountId: "bank-usdc",
      amount: Money.of("1000", USDC),
      cost: { kind: "ASSUMED_AT_MARKET" },
    });
    expect(entry.postings[0].functionalAmount.toString()).toBe("1250000");
    expect(entry.lotsCreated[0].costRemainingFunctional.toString()).toBe("1250000");
  });

  it("rejects an explicit cost that is not in the functional currency", () => {
    const { ctx } = makeContext();
    expect(() =>
      planOpeningBalance(ctx, {
        accountId: "bank-usdc",
        amount: Money.of("1000", USDC),
        cost: { kind: "EXPLICIT", functional: Money.of("1000", USD) },
      }),
    ).toThrow(InvalidOperationError);
  });

  it("needs no cost, no lot and no rate for a functional-currency asset", () => {
    const { ctx, rateCalls } = makeContext();
    const entry = planOpeningBalance(ctx, { accountId: "bank-ars", amount: Money.of("5000", ARS) });
    expect(show(entry.postings)).toEqual([
      ["bank-ars", "5000", "5000"],
      ["sys-opening", "-5000", "-5000"],
    ]);
    expect(entry.lotsCreated).toEqual([]);
    expect(rateCalls).toEqual([]);
  });

  it("mirrors the entry for a liability and creates no lot", () => {
    const { ctx } = makeContext();
    const entry = planOpeningBalance(ctx, { accountId: "card-ars", amount: Money.of("1000", ARS) });
    expect(show(entry.postings)).toEqual([
      ["card-ars", "-1000", "-1000"],
      ["sys-opening", "1000", "1000"],
    ]);
    expect(entry.lotsCreated).toEqual([]);
  });

  it("rejects an amount with more decimals than the currency scale instead of rounding it", () => {
    const { ctx } = makeContext();
    expect(() => planOpeningBalance(ctx, { accountId: "bank-ars", amount: Money.of("10.001", ARS) })).toThrow(AmountPrecisionError);
  });

  it("rejects a zero or negative amount", () => {
    const { ctx } = makeContext();
    expect(() => planOpeningBalance(ctx, { accountId: "bank-ars", amount: Money.of("0", ARS) })).toThrow(InvalidOperationError);
    expect(() => planOpeningBalance(ctx, { accountId: "bank-ars", amount: Money.of("-5", ARS) })).toThrow(InvalidOperationError);
  });

  it("rejects an account that is neither asset nor liability", () => {
    const { ctx } = makeContext();
    expect(() => planOpeningBalance(ctx, { accountId: "income-salary", amount: Money.of("5", ARS) })).toThrow(InvalidOperationError);
  });
});

describe("planOpeningBalance lots", () => {
  it("creates the lot in the opened account", () => {
    const { ctx } = makeContext();
    const entry = planOpeningBalance(ctx, {
      accountId: "wallet-usdc-2",
      amount: Money.of("10", USDC),
      cost: { kind: "EXPLICIT", functional: Money.of("12000.00", ARS) },
    });
    expect(entry.lotsCreated.map((l) => l.accountId)).toEqual(["wallet-usdc-2"]);
  });
});
