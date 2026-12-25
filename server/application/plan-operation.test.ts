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
import { ARS, BTC, USD, USDC, makeContext } from "@/server/domain/testing/fixtures";

const META = { idempotencyKey: "key-1", effectiveAt: "2026-03-10T12:00:00Z", description: "test" };
const currencies = new Map([ARS, USD, USDC, BTC].map((c) => [c.code, c]));

/** Everything observable about a plan, as text, so two plans can be compared exactly. */
const summary = (plan: PlannedEntry) => ({
  postings: plan.postings.map((p) => [p.accountId, p.currency.code, p.amount.toFixed(), p.functionalAmount.toFixed(), p.rate.rate.toFixed(), p.rate.origin]),
});

const usdc = (v: string) => Money.of(v, USDC);
const ars = (v: string) => Money.of(v, ARS);
const context = () => makeContext();

describe("planOperation", () => {
  it("plans an opening balance like planOpeningBalance", () => {
    const command = parsePostCommand({ ...META, type: "OPENING_BALANCE", accountId: "bank-usdc", amount: { currency: "USDC", amount: "100" } });
    const expected = planOpeningBalance(context(), { accountId: "bank-usdc", amount: usdc("100") });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
  });

  it("plans income like planIncome", () => {
    const command = parsePostCommand({
      ...META,
      type: "INCOME",
      assetAccountId: "bank-usdc",
      incomeLines: [{ accountId: "income-salary", amount: { currency: "USDC", amount: "1000" } }],
    });
    const expected = planIncome(context(), { assetAccountId: "bank-usdc", incomeLines: [{ accountId: "income-salary", amount: usdc("1000") }] });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
  });

  it("plans an expense like planExpense", () => {
    const command = parsePostCommand({
      ...META,
      type: "EXPENSE",
      assetAccountId: "bank-usdc",
      lines: [{ accountId: "expense-food", amount: { currency: "USDC", amount: "10" } }],
    });
    const expected = planExpense(context(), { assetAccountId: "bank-usdc", lines: [{ accountId: "expense-food", amount: usdc("10") }] });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
  });

  it("plans a transfer like planTransfer", () => {
    const command = parsePostCommand({
      ...META,
      type: "TRANSFER",
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: { currency: "USDC", amount: "100" },
    });
    const expected = planTransfer(context(), {
      fromAccountId: "bank-usdc",
      toAccountId: "wallet-usdc-2",
      amount: usdc("100"),
    });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
  });

  it("plans a conversion like planConversion", () => {
    const command = parsePostCommand({
      ...META,
      type: "CONVERSION",
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: { currency: "USDC", amount: "1000" },
      to: { currency: "USD", amount: "998" },
    });
    const expected = planConversion(context(), {
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: usdc("1000"),
      to: Money.of("998", USD),
    });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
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
    const expected = planAdjustment(context(), { accountId: "bank-ars", direction: "INCREASE", amount: ars("50"), reason: "cash count" });
    expect(summary(planOperation(context(), command, currencies))).toEqual(summary(expected));
  });

  it("ignores a cost, an executed value and a rate override", () => {
    const override = { rateOverrides: [{ base: "USDC", quote: "ARS", rate: "1300", reason: "receipt" }] };
    const opening = parsePostCommand({
      ...META,
      ...override,
      type: "OPENING_BALANCE",
      accountId: "bank-usdc",
      amount: { currency: "USDC", amount: "100" },
      cost: { kind: "EXPLICIT", functional: { currency: "ARS", amount: "120000" } },
    });
    expect(summary(planOperation(context(), opening, currencies))).toEqual(summary(planOpeningBalance(context(), { accountId: "bank-usdc", amount: usdc("100") })));

    const conversion = parsePostCommand({
      ...META,
      ...override,
      type: "CONVERSION",
      fromAccountId: "bank-usdc",
      toAccountId: "bank-usd",
      from: { currency: "USDC", amount: "1000" },
      to: { currency: "USD", amount: "998" },
      executedFunctional: { currency: "ARS", amount: "1250000" },
    });
    const planned = planConversion(context(), { fromAccountId: "bank-usdc", toAccountId: "bank-usd", from: usdc("1000"), to: Money.of("998", USD) });
    expect(summary(planOperation(context(), conversion, currencies))).toEqual(summary(planned));
  });

  it("rejects a currency the ledger does not know", () => {
    const command = parsePostCommand({
      ...META,
      type: "EXPENSE",
      assetAccountId: "bank-usdc",
      lines: [{ accountId: "expense-food", amount: { currency: "XYZ", amount: "10" } }],
    });
    expect(() => planOperation(context(), command, currencies)).toThrow(ValidationError);
  });
});
