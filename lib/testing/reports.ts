import type { RouterOutputs } from "@/lib/trpc/client";
import { BANK_ARS, BANK_USD, type TestAccount } from "./accounts";

export type TestNetWorth = RouterOutputs["report"]["netWorth"];
export type TestBalance = RouterOutputs["report"]["balances"]["lines"][number];

const WEEK_MS = 7 * 24 * 3600 * 1000;
export const NOW = "2026-12-23T15:00:00.000Z";

export function balance(account: TestAccount, native: string, functional = native): TestBalance {
  return { accountId: account.id, name: account.name, kind: account.kind, ...(account.currency !== undefined && { currency: account.currency }), native, functional };
}

/** 1,000 ARS and 10 USD at 1,250.50. */
export function netWorth(over: Partial<TestNetWorth> = {}): TestNetWorth {
  return {
    asOf: NOW,
    displayCurrency: "ARS",
    basis: { rateSource: "manual", maxAgeMs: WEEK_MS, valuation: "closing rate" },
    lines: [
      { accountId: BANK_ARS.id, name: "Bank", kind: "ASSET", currency: "ARS", native: "1000", value: "1000.00", rate: "1", rateOrigin: "TABLE" },
      { accountId: BANK_USD.id, name: "Dollars", kind: "ASSET", currency: "USD", native: "10", value: "12505.00", rate: "1250.5", rateOrigin: "TABLE" },
    ],
    total: "13505.00",
    complete: true,
    unvalued: [],
    ...over,
  };
}

/** The dollars could not be valued. */
export function partialNetWorth(over: Partial<TestNetWorth> = {}): TestNetWorth {
  const { lines } = netWorth();
  return netWorth({
    lines: [lines[0]!, { accountId: BANK_USD.id, name: "Dollars", kind: "ASSET", currency: "USD", native: "10" }],
    total: "1000.00",
    complete: false,
    unvalued: [{ accountId: BANK_USD.id, currency: "USD", at: NOW, reason: "RATE_NOT_FOUND" }],
    ...over,
  });
}
