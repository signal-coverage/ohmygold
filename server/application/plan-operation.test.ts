import { describe, expect, it } from "vitest";
import { parsePostCommand } from "@/server/application/commands";
import { planOperation } from "@/server/application/plan-operation";
import { ValidationError } from "@/server/application/errors";
import {
  Money,
  planAdjustment,
  planConversion,
  planExpense,
  planIncome,
  planOpeningBalance,
  planTransfer,
  type PlannedEntry,
} from "@/server/domain";
import { ARS, BTC, USD, USDC, makeContext, makeLot } from "@/server/domain/testing/fixtures";

const META = { idempotencyKey: "key-1", effectiveAt: "2026-03-10T12:00:00Z", description: "test" };
const currencies = new Map([ARS, USD, USDC, BTC].map((c) => [c.code, c]));
const lots = () => [makeLot({ id: "lot-1", accountId: "bank-usdc", qty: "5000", cost: "6000000", when: "2026-03-01T00:00:00Z" })];

/** Everything observable about a plan, as text, so two plans can be compared exactly. */
const summary = (plan: PlannedEntry) => ({
  postings: plan.postings.map((p) => [p.accountId, p.currency.code, p.amount.toFixed(), p.functionalAmount.toFixed(), p.rate.rate.toFixed(), p.rate.origin]),
  created: plan.lotsCreated.map((l) => [l.id, l.accountId, l.qtyInitial.toFixed(), l.costRemainingFunctional.toFixed(), l.sourcePostingRef]),
  consumed: plan.consumptions.map((c) => [c.lotId, c.qty.toFixed(), c.costFunctional.toFixed(), c.postingRef]),
});

const usdc = (v: string) => Money.of(v, USDC);
const ars = (v: string) => Money.of(v, ARS);

describe("planOperation", () => {
  it("plans an opening balance like planOpeningBalance", () => {
    const command = parsePostCommand({
      ...META,
      type: "OPENING_BALANCE",
      accountId: "bank-usdc",
      amount: { currency: "USDC", amount: "100" },
      cost: { kind: "EXPLICIT", functional: { currency: "ARS", amount: "120000" } },
    });
    const expected = planOpeningBalance(makeContext().ctx, { accountId: "bank-usdc", amount: usdc("100"), cost: { kind: "EXPLICIT", functional: ars("120000") } });
    expect(summary(planOperation(makeContext().ctx, command, currencies))).toEqual(summary(expected));
  });

  it("plans income like planIncome", () => {
    const command = parsePostCommand({
      ...META,
      type: "INCOME",
      assetAccountId: "bank-usdc",
      incomeLines: [{ accountId: "income-salary", amount: { currency: "USDC", amount: "1000" } }],
    });
    const expected = planIncome(makeContext().ctx, { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: usdc("1000") }] });
    expect(summary(planOperation(makeContext().ctx, command, currencies))).toEqual(summary(expected));
  });

  it("plans an expense like planExpense", () => {
    const command = parsePostCommand({
      ...META,
      type: "EXPENSE",
      assetAccountId: "bank-usdc",
      lines: [{ accountId: "expense-food", amount: { currency: "USDC", amount: "10" } }],
    });
    const expected = planExpense(makeContext({ lots: lots() }).ctx, { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: usdc("10") }] });
    expect(summary(planOperation(makeContext({ lots: lots() }).ctx, command, currencies))).toEqual(summary(expected));
  });

  it("plans a transfer with a fee like planTransfer", () => {
    const command = parsePostCommand({
      ...META,
      type: "TRANSFER",
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: { currency: "USDC", amount: "100" },
      fee: { amount: { currency: "USDC", amount: "1" }, expenseAccountId: "expense-fees" },
    });
    const expected = planTransfer(makeContext({ lots: lots() }).ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: usdc("100"),
      fee: { amount: usdc("1"), expenseAccountId: "expense-fees" },
    });
    expect(summary(planOperation(makeContext({ lots: lots() }).ctx, command, currencies))).toEqual(summary(expected));
  });

  it("plans a conversion like planConversion", () => {
    const command = parsePostCommand({
      ...META,
      type: "CONVERSION",
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: { currency: "USDC", amount: "1000" },
      to: { currency: "USD", amount: "998" },
      executedFunctional: { currency: "ARS", amount: "1250000" },
    });
    const expected = planConversion(makeContext({ lots: lots() }).ctx, {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: usdc("1000"),
      to: Money.of("998", USD),
      executedFunctional: ars("1250000"),
    });
    expect(summary(planOperation(makeContext({ lots: lots() }).ctx, command, currencies))).toEqual(summary(expected));
  });

  it("plans an adjustment like planAdjustment", () => {
    const command = parsePostCommand({
      ...META,
      type: "ADJUSTMENT",
      accountId: "bank-ars",
      direction: "INCREASE",
      amount: { currency: "ARS", amount: "50" },
      reason: "cash count",
    });
    const expected = planAdjustment(makeContext().ctx, { accountId: "bank-ars", direction: "INCREASE", amount: ars("50"), reason: "cash count" });
    expect(summary(planOperation(makeContext().ctx, command, currencies))).toEqual(summary(expected));
  });

  it("uses a rate override over the table and records it as a user override", () => {
    const command = parsePostCommand({
      ...META,
      type: "INCOME",
      assetAccountId: "bank-usdc",
      incomeLines: [{ accountId: "income-salary", amount: { currency: "USDC", amount: "1000" } }],
      rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1300", reason: "receipt" }],
    });
    const { ctx, rateCalls } = makeContext({ rates: {} });
    const plan = planOperation(ctx, command, currencies);
    expect(rateCalls, "the table is not consulted for an overridden pair").toEqual([]);
    const asset = plan.postings[0];
    expect(asset.rate.origin).toBe("USER_OVERRIDE");
    expect(asset.functionalAmount.toFixed()).toBe("1300000");
  });

  it("rejects a currency the ledger does not know", () => {
    const command = parsePostCommand({
      ...META,
      type: "EXPENSE",
      assetAccountId: "bank-usdc",
      lines: [{ accountId: "expense-food", amount: { currency: "XYZ", amount: "10" } }],
    });
    expect(() => planOperation(makeContext({ lots: lots() }).ctx, command, currencies)).toThrow(ValidationError);
  });
});
