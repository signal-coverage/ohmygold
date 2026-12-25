import type { RouterOutputs } from "@/lib/trpc/client";
import { BANK_ARS, BANK_USD } from "./accounts";

export type TestNetWorth = RouterOutputs["report"]["netWorth"];

export const NOW = "2026-12-23T15:00:00.000Z";

/** 1,000 ARS and 10 USD. */
export function netWorth(over: Partial<TestNetWorth> = {}): TestNetWorth {
  return {
    asOf: NOW,
    currencies: [
      { currency: "ARS", lines: [{ accountId: BANK_ARS.id, name: "Bank", kind: "ASSET", balance: "1000" }], total: "1000" },
      { currency: "USD", lines: [{ accountId: BANK_USD.id, name: "Dollars", kind: "ASSET", balance: "10" }], total: "10" },
    ],
    ...over,
  };
}

/** What a report that values says when it has no rate for the dollars. */
export const UNVALUED_USD: RouterOutputs["report"]["incomeExpense"]["unvalued"] = [{ accountId: BANK_USD.id, currency: "USD", at: NOW, reason: "RATE_NOT_FOUND" }];
