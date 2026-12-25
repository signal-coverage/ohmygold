import { describe, expect, it } from "vitest";
import { d } from "@/server/domain/money/decimal";
import { AccountCurrencyMismatchError, CurrencyNettingError, UnknownAccountError, balanceEntry } from "@/server/domain/ledger/balance-entry";
import type { PlannedPosting } from "@/server/domain/ledger/types";
import { ARS, USD, USDC, makeAccounts } from "@/server/domain/testing/fixtures";
import type { Currency } from "@/server/domain/money/money";

const accounts = makeAccounts();

function p(accountId: string, currency: Currency, amount: string): PlannedPosting {
  return { accountId, currency, amount: d(amount) };
}

describe("balanceEntry", () => {
  it("adds nothing to an entry that nets to zero in each currency", () => {
    const input = [p("bank-ars", ARS, "-100"), p("sys-fxclr-ars", ARS, "100"), p("bank-usd", USD, "1"), p("sys-fxclr-usd", USD, "-1")];
    expect(balanceEntry(input, accounts)).toEqual(input);
  });

  it("rejects amounts of one currency that do not net to zero, the peso included", () => {
    expect(() => balanceEntry([p("bank-usdc", USDC, "100"), p("income-salary", USDC, "-99")], accounts)).toThrow(CurrencyNettingError);
    expect(() => balanceEntry([p("bank-ars", ARS, "100"), p("income-salary", ARS, "-99.99")], accounts)).toThrow(CurrencyNettingError);
  });

  it("rejects a posting in a currency other than the asset account's currency", () => {
    expect(() => balanceEntry([p("bank-ars", USD, "10"), p("income-salary", USD, "-10")], accounts)).toThrow(AccountCurrencyMismatchError);
  });

  it("rejects an account it does not know", () => {
    expect(() => balanceEntry([p("nowhere", ARS, "10"), p("income-salary", ARS, "-10")], accounts)).toThrow(UnknownAccountError);
  });

  it("lets income accounts take any currency", () => {
    expect(() => balanceEntry([p("bank-usdc", USDC, "10"), p("income-salary", USDC, "-10")], accounts)).not.toThrow();
  });
});
