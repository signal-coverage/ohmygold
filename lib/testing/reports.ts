import type { RouterOutputs } from "@/lib/trpc/client";
import { BANK_ARS, BANK_USD, FOOD, SALARY, uuid } from "./accounts";

export type TestNetWorth = RouterOutputs["report"]["netWorth"];
export type TestIncomeExpense = RouterOutputs["report"]["incomeExpense"];
export type TestCashFlow = RouterOutputs["report"]["cashFlow"];

export type TestStatement = RouterOutputs["report"]["statement"];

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

/** November and December in ARS, with 500 carried in, and 10 USD bought in December. */
export function cashFlow(over: Partial<TestCashFlow> = {}): TestCashFlow {
  const still = { inflow: "0", outflow: "0", net: "0", conversions: "0", adjustments: "0" };
  return {
    from: "2026-11-01",
    to: "2026-12-31",
    currencies: [
      {
        currency: "ARS",
        months: [
          { month: "2026-11", opening: "500", inflow: "2000", outflow: "0", net: "2000", conversions: "0", adjustments: "0", closing: "2500" },
          { month: "2026-12", opening: "2500", inflow: "0", outflow: "150.25", net: "-150.25", conversions: "-1200", adjustments: "-100", closing: "1049.75" },
        ],
        total: { opening: "500", inflow: "2000", outflow: "150.25", net: "1849.75", conversions: "-1200", adjustments: "-100", closing: "1049.75" },
      },
      {
        currency: "USD",
        months: [
          { month: "2026-11", opening: "0", ...still, closing: "0" },
          { month: "2026-12", opening: "0", ...still, conversions: "10", closing: "10" },
        ],
        total: { opening: "0", ...still, conversions: "10", closing: "10" },
      },
    ],
    ...over,
  };
}

/** A dollar account: 1,000 USD carried in, then 250 spent and 100 earned. */
export function statement(over: Partial<TestStatement> = {}): TestStatement {
  const line = (seq: number, type: string, amount: string, running: string): TestStatement["lines"][number] => ({
    date: "2026-12-05",
    entryId: uuid(2000 + seq),
    operationId: uuid(1000 + seq),
    seq,
    kind: "POSTING",
    description: `Movement ${seq}`,
    type,
    amount,
    running,
  });
  return { accountId: BANK_USD.id, currency: "USD", opening: "1000", lines: [line(4, "EXPENSE", "-250", "750"), line(5, "INCOME", "100", "850")], closing: "850", ...over };
}
