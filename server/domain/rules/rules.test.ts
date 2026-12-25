import { describe, expect, it } from "vitest";
import { CurrencyNettingError, balanceEntry } from "@/server/domain/ledger/balance-entry";
import type { PlannedPosting } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import { Money, type Currency } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { planReversal } from "@/server/domain/reversal/reverse";
import { planAdjustment } from "@/server/domain/rules/adjustment";
import { planConversion } from "@/server/domain/rules/conversion";
import { planExpense } from "@/server/domain/rules/expense";
import { planIncome } from "@/server/domain/rules/income";
import { planOpeningBalance } from "@/server/domain/rules/opening-balance";
import { planTransfer } from "@/server/domain/rules/transfer";
import { InvalidOperationError, type PlannedEntry } from "@/server/domain/rules/types";
import { ARS, BTC, USD, USDC, at, makeAccounts, makeContext, postEntry } from "@/server/domain/testing/fixtures";

const NOW = at("2026-03-10T12:00:00Z");
const ctx = () => makeContext({ effectiveAt: NOW });

/** The planned postings as `account amount currency`. Each is also worth its own amount: see `posting` in `helpers.ts`. */
function rows(plan: PlannedEntry): string[] {
  expect(Object.keys(plan)).toEqual(["postings"]);
  for (const p of plan.postings) {
    expect(p.functionalAmount.toFixed()).toBe(p.amount.toFixed());
    expect(p.rate).toEqual(identityRate(NOW));
  }
  return plan.postings.map((p) => `${p.accountId} ${p.amount.toFixed()} ${p.currency.code}`);
}

describe("what each movement records", () => {
  it("converts between two currencies through the clearing account of each", () => {
    const plan = planConversion(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-usd", from: Money.of("125000", ARS), to: Money.of("100", USD) });
    expect(rows(plan)).toEqual(["bank-ars -125000 ARS", "sys-fxclr-ars 125000 ARS", "bank-usd 100 USD", "sys-fxclr-usd -100 USD"]);
  });

  it("converts between two currencies neither of which is the peso", () => {
    const plan = planConversion(ctx(), { fromAccountId: "bank-usdc", toAccountId: "bank-btc", from: Money.of("1000", USDC), to: Money.of("0.0125", BTC) });
    expect(rows(plan)).toEqual(["bank-usdc -1000 USDC", "sys-fxclr-usdc 1000 USDC", "bank-btc 0.0125 BTC", "sys-fxclr-btc -0.0125 BTC"]);
  });

  it("spends the amount typed, whatever that money was bought at", () => {
    const plan = planExpense(ctx(), { assetAccountId: "bank-usd", lines: [{ accountId: "expense-food", amount: Money.of("10", USD) }] });
    expect(rows(plan)).toEqual(["expense-food 10 USD", "bank-usd -10 USD"]);
  });

  it("records an income net of what was withheld", () => {
    const plan = planIncome(ctx(), {
      assetAccountId: "bank-ars",
      incomeLines: [{ accountId: "income-salary", amount: Money.of("1000", ARS) }],
      deductionLines: [{ accountId: "expense-taxes", amount: Money.of("170", ARS) }],
    });
    expect(rows(plan)).toEqual(["bank-ars 830 ARS", "income-salary -1000 ARS", "expense-taxes 170 ARS"]);
  });

  it("opens a balance with no cost", () => {
    const plan = planOpeningBalance(ctx(), { accountId: "bank-usd", amount: Money.of("500", USD) });
    expect(rows(plan)).toEqual(["bank-usd 500 USD", "sys-opening -500 USD"]);
  });

  it("opens a debt with the signs mirrored", () => {
    const plan = planOpeningBalance(ctx(), { accountId: "card-ars", amount: Money.of("20000", ARS) });
    expect(rows(plan)).toEqual(["card-ars -20000 ARS", "sys-opening 20000 ARS"]);
  });

  it("adjusts a balance down against the unreconciled difference", () => {
    const plan = planAdjustment(ctx(), { accountId: "bank-ars", direction: "DECREASE", amount: Money.of("1000", ARS), reason: "counted again" });
    expect(rows(plan)).toEqual(["bank-ars -1000 ARS", "sys-unreconciled 1000 ARS"]);
  });

  it("adjusts a balance up against the unreconciled difference", () => {
    const plan = planAdjustment(ctx(), { accountId: "bank-usd", direction: "INCREASE", amount: Money.of("5", USD), reason: "found cash" });
    expect(rows(plan)).toEqual(["bank-usd 5 USD", "sys-unreconciled -5 USD"]);
  });

  it("moves money between own accounts of one currency", () => {
    const plan = planTransfer(ctx(), { fromAccountId: "bank-btc", toAccountId: "wallet-btc", amount: Money.of("0.5", BTC) });
    expect(rows(plan)).toEqual(["bank-btc -0.5 BTC", "wallet-btc 0.5 BTC"]);
  });
});

describe("what a movement refuses", () => {
  const usd = (amount: string) => Money.of(amount, USD);
  const ars = (amount: string) => Money.of(amount, ARS);

  it("refuses a conversion within one currency", () => {
    expect(() => planConversion(ctx(), { fromAccountId: "bank-ars", toAccountId: "wallet-ars", from: ars("1"), to: ars("1") })).toThrow(InvalidOperationError);
  });

  it("refuses a transfer to the same account or across currencies", () => {
    expect(() => planTransfer(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-ars", amount: ars("1") })).toThrow(InvalidOperationError);
    expect(() => planTransfer(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-usd", amount: ars("1") })).toThrow(InvalidOperationError);
  });

  const line = (accountId: string, amount: Money) => ({ accountId, amount });
  const salary = () => [line("income-salary", ars("100"))];

  it.each<[what: string, name: string, plan: (amount: string) => PlannedEntry]>([
    ["an expense line", "El importe del gasto", (a) => planExpense(ctx(), { assetAccountId: "bank-usd", lines: [line("expense-food", usd(a))] })],
    ["an income line", "El importe del ingreso", (a) => planIncome(ctx(), { assetAccountId: "bank-ars", incomeLines: [line("income-salary", ars(a))] })],
    ["an income deduction", "El importe del descuento", (a) => planIncome(ctx(), { assetAccountId: "bank-ars", incomeLines: salary(), deductionLines: [line("expense-taxes", ars(a))] })],
    ["an opening balance", "El saldo inicial", (a) => planOpeningBalance(ctx(), { accountId: "bank-usd", amount: usd(a) })],
    ["a transfer", "El importe de la transferencia", (a) => planTransfer(ctx(), { fromAccountId: "bank-ars", toAccountId: "wallet-ars", amount: ars(a) })],
    ["the amount converted", "El importe convertido", (a) => planConversion(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-usd", from: ars(a), to: usd("1") })],
    ["the amount received", "El importe recibido", (a) => planConversion(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-usd", from: ars("1"), to: usd(a) })],
    ["an adjustment", "El importe del ajuste", (a) => planAdjustment(ctx(), { accountId: "bank-ars", direction: "INCREASE", amount: ars(a), reason: "counted" })],
  ])("refuses %s of zero or less", (_what, name, plan) => {
    for (const amount of ["0", "-5"]) expect(() => plan(amount)).toThrow(`${name} debe ser mayor que cero`);
  });

  it("refuses an expense or an income without lines, and one on the wrong kind of account", () => {
    expect(() => planExpense(ctx(), { assetAccountId: "bank-usd", lines: [] })).toThrow(InvalidOperationError);
    expect(() => planIncome(ctx(), { assetAccountId: "bank-usd", incomeLines: [] })).toThrow(InvalidOperationError);
    expect(() => planExpense(ctx(), { assetAccountId: "bank-usd", lines: [{ accountId: "income-salary", amount: usd("1") }] })).toThrow(InvalidOperationError);
    expect(() => planExpense(ctx(), { assetAccountId: "card-ars", lines: [{ accountId: "expense-food", amount: ars("1") }] })).toThrow(InvalidOperationError);
  });

  it("refuses an account of a kind the movement does not take", () => {
    const amount = ars("1");
    // By its message: an account with no currency would also be refused as a change of currency.
    expect(() => planTransfer(ctx(), { fromAccountId: "bank-ars", toAccountId: "expense-food", amount })).toThrow("es EXPENSE; se esperaba ASSET");
    expect(() => planTransfer(ctx(), { fromAccountId: "income-salary", toAccountId: "bank-ars", amount })).toThrow("es INCOME; se esperaba ASSET");
    expect(() => planIncome(ctx(), { assetAccountId: "card-ars", incomeLines: [{ accountId: "income-salary", amount }] })).toThrow(InvalidOperationError);
    expect(() => planAdjustment(ctx(), { accountId: "card-ars", direction: "INCREASE", amount, reason: "counted" })).toThrow(InvalidOperationError);
    expect(() => planOpeningBalance(ctx(), { accountId: "expense-food", amount })).toThrow(InvalidOperationError);
  });

  it("refuses deductions that leave nothing", () => {
    const incomeLines = [{ accountId: "income-salary", amount: ars("100") }];
    const deductionLines = [{ accountId: "expense-taxes", amount: ars("100") }];
    expect(() => planIncome(ctx(), { assetAccountId: "bank-ars", incomeLines, deductionLines })).toThrow(InvalidOperationError);
  });

  it("refuses lines in a currency other than the account's", () => {
    expect(() => planExpense(ctx(), { assetAccountId: "bank-usd", lines: [line("expense-food", ars("1"))] })).toThrow(CurrencyNettingError);
    expect(() => planIncome(ctx(), { assetAccountId: "bank-usd", incomeLines: salary() })).toThrow(CurrencyNettingError);
  });

  it("refuses an adjustment without a reason", () => {
    expect(() => planAdjustment(ctx(), { accountId: "bank-ars", direction: "INCREASE", amount: ars("1"), reason: "  " })).toThrow(InvalidOperationError);
  });
});

describe("balanceEntry", () => {
  const posting = (accountId: string, currency: Currency, amount: string): PlannedPosting => ({
    accountId,
    currency,
    amount: d(amount),
    functionalAmount: d(amount),
    rate: identityRate(NOW),
  });

  it("refuses amounts that only net across currencies", () => {
    const entry = [posting("bank-ars", ARS, "-100"), posting("bank-usd", USD, "100")];
    expect(() => balanceEntry(entry, makeAccounts())).toThrow(CurrencyNettingError);
  });
});

describe("a reversal", () => {
  it("mirrors its entry", () => {
    const plan = planConversion(ctx(), { fromAccountId: "bank-ars", toAccountId: "bank-usd", from: Money.of("125000", ARS), to: Money.of("100", USD) });
    const { mirror } = planReversal({
      original: postEntry(plan, { id: "E1", seq: 1, effectiveAt: NOW }),
      originalIsReversal: false,
      alreadyReversed: false,
      now: NOW,
      ledgerStatus: "ACTIVE",
      accounts: makeAccounts(),
    });
    expect(rows({ postings: mirror })).toEqual(["bank-ars 125000 ARS", "sys-fxclr-ars -125000 ARS", "bank-usd -100 USD", "sys-fxclr-usd 100 USD"]);
  });
});
