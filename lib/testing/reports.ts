import type { RouterOutputs } from "@/lib/trpc/client";
import { BANK_ARS, BANK_USD, FOOD, SALARY } from "./accounts";

export type TestNetWorth = RouterOutputs["report"]["netWorth"];
export type TestIncomeExpense = RouterOutputs["report"]["incomeExpense"];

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

/** November and December: a salary and food in ARS, with 1,000 ARS gone missing, and an income in USD. */
export function incomeExpense(over: Partial<TestIncomeExpense> = {}): TestIncomeExpense {
  return {
    from: "2026-11-01",
    to: "2026-12-31",
    currencies: [
      {
        currency: "ARS",
        months: [
          { month: "2026-11", income: "2000", expense: "0", net: "2000" },
          { month: "2026-12", income: "0", expense: "150.25", net: "-150.25" },
        ],
        categories: [
          { accountId: SALARY.id, name: "Salary", kind: "INCOME", byMonth: { "2026-11": "2000" }, total: "2000" },
          { accountId: FOOD.id, name: "Food", kind: "EXPENSE", byMonth: { "2026-12": "150.25" }, total: "150.25" },
        ],
        totals: { income: "2000", expense: "150.25", net: "1849.75" },
        unreconciled: { byMonth: { "2026-12": "-1000" }, total: "-1000" },
      },
      {
        currency: "USD",
        months: [
          { month: "2026-11", income: "200", expense: "0", net: "200" },
          { month: "2026-12", income: "0", expense: "0", net: "0" },
        ],
        categories: [{ accountId: SALARY.id, name: "Salary", kind: "INCOME", byMonth: { "2026-11": "200" }, total: "200" }],
        totals: { income: "200", expense: "0", net: "200" },
        unreconciled: { byMonth: {}, total: "0" },
      },
    ],
    ...over,
  };
}
