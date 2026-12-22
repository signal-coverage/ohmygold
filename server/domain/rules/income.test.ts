import { describe, expect, it } from "vitest";
import { CurrencyNettingError } from "@/server/domain/ledger/balance-entry";
import { Money } from "@/server/domain/money/money";
import { planIncome } from "@/server/domain/rules/income";
import { InvalidOperationError } from "@/server/domain/rules/types";
import { ARS, USD, USDC, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const show = (postings: { accountId: string; amount: { toString(): string }; functionalAmount: { toString(): string } }[]) =>
  postings.map((p) => [p.accountId, p.amount.toString(), p.functionalAmount.toString()]);

describe("planIncome", () => {
  it("debits the foreign asset at spot, credits income, and creates a lot at spot cost", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const entry = planIncome(ctx, {
      assetAccountId: "bank-usdc",
      incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }],
    });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "1000", "1200000"],
      ["income-salary", "-1000", "-1200000"],
    ]);
    expect(entry.lotsCreated).toHaveLength(1);
    expect(entry.lotsCreated[0].costRemainingFunctional.toString()).toBe("1200000");
  });

  it("supports gross salary with a withholding line (R22)", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const entry = planIncome(ctx, {
      assetAccountId: "bank-usdc",
      incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", USDC) }],
      deductionLines: [{ accountId: "expense-taxes", amount: Money.of("100", USDC) }],
    });
    expect(show(entry.postings)).toEqual([
      ["bank-usdc", "900", "1080000"],
      ["income-salary", "-1000", "-1200000"],
      ["expense-taxes", "100", "120000"],
    ]);
    expect(entry.lotsCreated[0].qtyInitial.toString()).toBe("900");
  });

  it("rejects income lines in a currency other than the asset's", () => {
    const { ctx } = makeContext();
    expect(() =>
      planIncome(ctx, {
        assetAccountId: "bank-usdc",
        incomeLines: [{ accountId: "income-salary", amount: Money.of("10", USD) }],
      }),
    ).toThrow(CurrencyNettingError);
  });

  it("rejects zero or negative amounts and an empty line list", () => {
    const { ctx } = makeContext();
    const line = (amount: string) => [{ accountId: "income-salary", amount: Money.of(amount, USDC) }];
    expect(() => planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: line("0") })).toThrow(InvalidOperationError);
    expect(() => planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: line("-5") })).toThrow(InvalidOperationError);
    expect(() => planIncome(ctx, { assetAccountId: "bank-usdc", incomeLines: [] })).toThrow(InvalidOperationError);
  });

  it("rejects deductions that consume the whole income", () => {
    const { ctx } = makeContext();
    expect(() =>
      planIncome(ctx, {
        assetAccountId: "bank-usdc",
        incomeLines: [{ accountId: "income-salary", amount: Money.of("100", USDC) }],
        deductionLines: [{ accountId: "expense-taxes", amount: Money.of("100", USDC) }],
      }),
    ).toThrow(InvalidOperationError);
  });

  it("books functional income without a lot or a rate lookup", () => {
    const { ctx, rateCalls } = makeContext();
    const entry = planIncome(ctx, {
      assetAccountId: "bank-ars",
      incomeLines: [{ accountId: "income-salary", amount: Money.of("50000", ARS) }],
    });
    expect(show(entry.postings)).toEqual([
      ["bank-ars", "50000", "50000"],
      ["income-salary", "-50000", "-50000"],
    ]);
    expect(entry.lotsCreated).toEqual([]);
    expect(rateCalls).toEqual([]);
  });

  it("only accepts an asset account as the destination", () => {
    const { ctx } = makeContext();
    expect(() =>
      planIncome(ctx, { assetAccountId: "expense-food", incomeLines: [{ accountId: "income-salary", amount: Money.of("5", ARS) }] }),
    ).toThrow(InvalidOperationError);
  });
});

describe("planIncome lots", () => {
  it("creates the lot in the receiving account", () => {
    const { ctx } = makeContext({ rates: { "USDC/ARS": "1200" } });
    const entry = planIncome(ctx, {
      assetAccountId: "wallet-usdc-2",
      incomeLines: [{ accountId: "income-salary", amount: Money.of("10", USDC) }],
    });
    expect(entry.lotsCreated.map((l) => l.accountId)).toEqual(["wallet-usdc-2"]);
  });
});
