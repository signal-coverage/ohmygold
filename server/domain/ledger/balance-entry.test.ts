import { describe, expect, it } from "vitest";
import { Decimal, d } from "@/server/domain/money/decimal";
import { identityRate } from "@/server/domain/rates/rates";
import {
  AccountCurrencyMismatchError,
  CurrencyNettingError,
  UnbalancedEntryError,
  balanceEntry,
} from "@/server/domain/ledger/balance-entry";
import type { PlannedPosting } from "@/server/domain/ledger/types";
import { ARS, USD, USDC, at, makeAccounts } from "@/server/domain/testing/fixtures";
import type { Currency } from "@/server/domain/money/money";

const when = at("2026-03-10T12:00:00Z");
const opts = { functional: ARS, roundingAccountId: "sys-rounding", accounts: makeAccounts() };

function p(accountId: string, currency: Currency, amount: string, functionalAmount: string): PlannedPosting {
  return { accountId, currency, amount: d(amount), functionalAmount: d(functionalAmount), rate: identityRate(when) };
}

describe("balanceEntry", () => {
  it("returns an already balanced entry unchanged", () => {
    const input = [p("bank-usdc", USDC, "10", "12000"), p("income-salary", USDC, "-10", "-12000")];
    expect(balanceEntry(input, opts)).toEqual(input);
  });

  it("books a one-minor-unit residue to the rounding account", () => {
    const input = [p("bank-usdc", USDC, "10", "12000.01"), p("income-salary", USDC, "-10", "-12000")];
    const out = balanceEntry(input, opts);
    expect(out).toHaveLength(3);
    const rounding = out[2];
    expect(rounding.accountId).toBe("sys-rounding");
    expect(rounding.currency).toBe(ARS);
    expect(rounding.functionalAmount.toString()).toBe("-0.01");
    expect(rounding.amount.toString()).toBe("-0.01");
    expect(out.reduce((s, x) => s.plus(x.functionalAmount), d("0")).isZero()).toBe(true);
  });

  it("rejects a residue larger than one minor unit per posting", () => {
    const input = [p("bank-usdc", USDC, "10", "12000.05"), p("income-salary", USDC, "-10", "-12000")];
    expect(() => balanceEntry(input, opts)).toThrow(UnbalancedEntryError);
  });

  it("rejects non-functional native amounts that do not net to zero", () => {
    const input = [p("bank-usdc", USDC, "100", "120000"), p("income-salary", USDC, "-99", "-120000")];
    expect(() => balanceEntry(input, opts)).toThrow(CurrencyNettingError);
  });

  it("does not require the functional currency to net natively", () => {
    const input = [p("bank-usdc", USDC, "10", "12000"), p("income-salary", USDC, "-10", "-11950"), p("sys-fx-gain", ARS, "-50", "-50")];
    expect(balanceEntry(input, opts)).toHaveLength(3);
  });

  it("rejects a posting in a currency other than the asset account's currency", () => {
    const input = [p("bank-ars", USD, "10", "12000"), p("income-salary", USD, "-10", "-12000")];
    expect(() => balanceEntry(input, opts)).toThrow(AccountCurrencyMismatchError);
  });

  it("rejects a non-finite functional amount instead of letting it through", () => {
    const bad = { ...p("bank-ars", ARS, "10", "10"), functionalAmount: new Decimal(Number.NaN) };
    expect(() => balanceEntry([bad, p("income-salary", ARS, "-10", "-10")], opts)).toThrow(UnbalancedEntryError);
  });

  it("lets income accounts take any currency", () => {
    const input = [p("bank-usdc", USDC, "10", "12000"), p("income-salary", USDC, "-10", "-12000")];
    expect(() => balanceEntry(input, opts)).not.toThrow();
  });
});
