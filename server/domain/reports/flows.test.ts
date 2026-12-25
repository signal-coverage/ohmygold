import { describe, expect, it } from "vitest";
import { cashFlow, incomeExpense } from "@/server/domain/reports/flows";
import { ARS, DAY, USDC, acct, entry, rate } from "@/server/domain/reports/fixtures";

const POLICY = { source: "MANUAL", maxAgeMs: 7 * DAY };

const accounts = [
  acct("bank", "ASSET", { currency: "ARS" }),
  acct("bank2", "ASSET", { currency: "ARS" }),
  acct("usdc", "ASSET", { currency: "USDC" }),
  acct("salary", "INCOME", { name: "Salary" }),
  acct("food", "EXPENSE", { name: "Food" }),
  acct("fxg", "INCOME", { name: "Realized FX gain", systemKey: "REALIZED_FX_GAIN" }),
  acct("fxl", "EXPENSE", { name: "Realized FX loss", systemKey: "REALIZED_FX_LOSS" }),
  acct("opening", "EQUITY", { systemKey: "OPENING_BALANCES" }),
];

const salary = entry({ id: "e1", seq: 1, at: "2026-02-10T15:00:00Z", lines: [["bank", "ARS", "1000", "1000"], ["salary", "ARS", "-1000", "-1000"]] });
const lunch = entry({ id: "e2", seq: 2, at: "2026-03-05T15:00:00Z", lines: [["food", "ARS", "300", "300"], ["bank", "ARS", "-300", "-300"]] });
const base = { accounts, from: "2026-02-01", to: "2026-03-31", display: ARS, functional: ARS, rates: [], policy: POLICY };

describe("incomeExpense", () => {
  it("buckets income and expense by local month with positive magnitudes", () => {
    const report = incomeExpense({ ...base, entries: [salary, lunch] });
    expect(report.months).toEqual([
      { month: "2026-02", income: "1000.00", expense: "0.00", net: "1000.00" },
      { month: "2026-03", income: "0.00", expense: "300.00", net: "-300.00" },
    ]);
    expect(report.totals).toEqual({ income: "1000.00", expense: "300.00", net: "700.00" });
    expect(report.categories.map((c) => [c.accountId, c.kind, c.total, c.byMonth])).toEqual([
      ["salary", "INCOME", "1000.00", { "2026-02": "1000.00" }],
      ["food", "EXPENSE", "300.00", { "2026-03": "300.00" }],
    ]);
    expect(report).toMatchObject({ from: "2026-02-01", to: "2026-03-31", displayCurrency: "ARS", complete: true, unvalued: [] });
  });

  it("nets a reversed expense to zero", () => {
    const reversal = entry({ id: "e3", seq: 3, at: "2026-03-06T15:00:00Z", kind: "REVERSAL", reverses: "e2", lines: [["food", "ARS", "-300", "-300"], ["bank", "ARS", "300", "300"]] });
    const report = incomeExpense({ ...base, entries: [lunch, reversal] });
    expect(report.categories).toHaveLength(1);
    expect(report.categories[0]).toMatchObject({ accountId: "food", total: "0.00" });
    expect(report.totals.expense).toBe("0.00");
  });

  it("keeps realized FX on its own line and out of the categories", () => {
    const sale = entry({ id: "e4", seq: 4, at: "2026-03-07T15:00:00Z", lines: [["usdc", "USDC", "-10", "-12000"], ["bank", "ARS", "12500", "12500"], ["fxg", "ARS", "-500", "-500"]] });
    const loss = entry({ id: "e5", seq: 5, at: "2026-03-08T15:00:00Z", lines: [["usdc", "USDC", "-1", "-1200"], ["bank", "ARS", "1100", "1100"], ["fxl", "ARS", "100", "100"]] });
    const report = incomeExpense({ ...base, entries: [sale, loss] });
    expect(report.categories).toEqual([]);
    expect(report.totals).toEqual({ income: "0.00", expense: "0.00", net: "0.00" });
    expect(report.realizedFx).toEqual({ byMonth: { "2026-03": "400.00" }, total: "400.00" });
  });

  it("ignores transfers", () => {
    const transfer = entry({ id: "e6", seq: 6, at: "2026-03-09T15:00:00Z", lines: [["bank2", "ARS", "50", "50"], ["bank", "ARS", "-50", "-50"]] });
    const report = incomeExpense({ ...base, entries: [transfer] });
    expect(report.categories).toEqual([]);
    expect(report.totals.net).toBe("0.00");
  });

  it("buckets an entry typed at 22:00 on the last day of a month in that month", () => {
    const lateNight = entry({ id: "e7", seq: 7, at: "2026-02-28T22:00:00Z", lines: [["food", "ARS", "10", "10"], ["bank", "ARS", "-10", "-10"]] });
    const report = incomeExpense({ ...base, entries: [lateNight] });
    expect(report.categories[0]?.byMonth).toEqual({ "2026-02": "10.00" });
  });

  it("leaves out entries outside the range", () => {
    const report = incomeExpense({ ...base, from: "2026-03-01", entries: [salary, lunch] });
    expect(report.months.map((m) => m.month)).toEqual(["2026-03"]);
    expect(report.totals.income).toBe("0.00");
  });

  it("translates to the display currency at each entry's own date and flags a missing rate", () => {
    const rates = [rate("r1", "USDC", "ARS", "1000", "2026-02-09T00:00:00Z"), rate("r2", "USDC", "ARS", "1500", "2026-03-04T00:00:00Z")];
    const report = incomeExpense({ ...base, entries: [salary, lunch], display: USDC, rates });
    expect(report.categories.map((c) => c.total)).toEqual(["1.000000", "0.200000"]);
    expect(report.totals).toEqual({ income: "1.000000", expense: "0.200000", net: "0.800000" });

    const missing = incomeExpense({ ...base, entries: [salary, lunch], display: USDC, rates: [rates[0]!] });
    expect(missing.complete).toBe(false);
    expect(missing.unvalued).toEqual([{ accountId: "food", currency: "ARS", at: "2026-03-05T15:00:00.000Z", reason: "RATE_STALE" }]);
    expect(missing.totals.expense).toBe("0.000000");
  });
});

describe("incomeExpense by category", () => {
  const books = [
    ...accounts,
    acct("spending", "EXPENSE", { name: "Gastos", systemKey: "EXPENSES" }),
    acct("earnings", "INCOME", { name: "Ingresos", systemKey: "INCOME" }),
    acct("rounding", "EXPENSE", { name: "Rounding", systemKey: "ROUNDING" }),
  ];
  const eating = { id: "c-eating", name: "Eating out", type: "EXPENSE" };
  const work = { id: "c-work", name: "Work", type: "INCOME" };
  const byCategory = { ...base, accounts: books };
  const spent = (id: string, seq: number, account: string, amount: string) =>
    entry({ id, seq, at: "2026-03-05T15:00:00Z", lines: [[account, "ARS", amount, amount], ["bank", "ARS", `-${amount}`, `-${amount}`]] });

  it("groups labelled operations by category and leaves realized FX apart", () => {
    // The same category on a system posting and on an account of the old books, with the FX result of paying in USDC.
    const card = entry({ id: "s1", seq: 1, at: "2026-03-05T15:00:00Z", lines: [["spending", "ARS", "1200", "1200"], ["usdc", "USDC", "-1", "-1000"], ["fxg", "ARS", "-200", "-200"]] });
    const old = spent("s2", 2, "food", "300");
    const unlabelled = spent("s3", 3, "spending", "40");
    const rounded = spent("s4", 4, "rounding", "1");
    const paid = entry({ id: "s5", seq: 5, at: "2026-03-06T15:00:00Z", lines: [["bank", "ARS", "5000", "5000"], ["earnings", "ARS", "-5000", "-5000"]] });
    const labels = new Map([["op-s1", eating], ["op-s2", eating], ["op-s4", eating], ["op-s5", work]]);

    const report = incomeExpense({ ...byCategory, labels, entries: [card, old, unlabelled, rounded, paid] });

    expect(report.categories.map((c) => [c.accountId, c.name, c.kind, c.total])).toEqual([
      ["c-work", "Work", "INCOME", "5000.00"],
      ["c-eating", "Eating out", "EXPENSE", "1500.00"],
      ["spending", "Gastos", "EXPENSE", "40.00"],
      ["rounding", "Rounding", "EXPENSE", "1.00"],
    ]);
    expect(report.realizedFx.total).toBe("200.00");
    expect(report.totals).toEqual({ income: "5000.00", expense: "1541.00", net: "3459.00" });
  });

  it("nets a reversal out inside its category", () => {
    const lunch = spent("s1", 1, "spending", "300");
    const dinner = spent("s2", 2, "spending", "100");
    const reversal = entry({ id: "s3", seq: 3, at: "2026-03-06T15:00:00Z", kind: "REVERSAL", reverses: "s1", lines: [["spending", "ARS", "-300", "-300"], ["bank", "ARS", "300", "300"]] });
    const labels = new Map([["op-s1", eating], ["op-s2", eating], ["op-s3", eating]]);

    const report = incomeExpense({ ...byCategory, labels, entries: [lunch, dinner, reversal] });

    expect(report.categories.map((c) => [c.accountId, c.total])).toEqual([["c-eating", "100.00"]]);
  });

  it("names the category's row on a posting it could not value", () => {
    const rates = [rate("r1", "USDC", "ARS", "1000", "2026-01-01T00:00:00Z")];
    const lunch = spent("s1", 1, "spending", "300");

    const report = incomeExpense({ ...byCategory, labels: new Map([["op-s1", eating]]), entries: [lunch], display: USDC, rates });

    expect(report.unvalued.map((line) => line.accountId)).toEqual(["c-eating"]);
    expect(report.categories.map((c) => c.accountId)).toEqual(["c-eating"]);
  });

  it("keeps tax withheld from labelled income out of the income category", () => {
    const salaryNet = entry({ id: "s1", seq: 1, at: "2026-03-05T15:00:00Z", lines: [["bank", "ARS", "800", "800"], ["earnings", "ARS", "-1000", "-1000"], ["food", "ARS", "200", "200"]] });

    const report = incomeExpense({ ...byCategory, labels: new Map([["op-s1", work]]), entries: [salaryNet] });

    expect(report.categories.map((c) => [c.accountId, c.kind, c.total])).toEqual([
      ["c-work", "INCOME", "1000.00"],
      ["food", "EXPENSE", "200.00"],
    ]);
  });
});

describe("cashFlow", () => {
  it("reports inflow, outflow and net of cash accounts per month in the functional currency", () => {
    const report = cashFlow({ accounts, entries: [salary, lunch], from: "2026-02-01", to: "2026-03-31", functional: ARS });
    expect(report.currency).toBe("ARS");
    expect(report.months).toEqual([
      { month: "2026-02", inflow: "1000.00", outflow: "0.00", net: "1000.00" },
      { month: "2026-03", inflow: "0.00", outflow: "300.00", net: "-300.00" },
    ]);
    expect(report.total).toEqual({ inflow: "1000.00", outflow: "300.00", net: "700.00" });
  });

  it("takes a reversed expense back out of the outflow instead of adding an inflow", () => {
    const reversal = entry({ id: "e3", seq: 3, at: "2026-03-06T15:00:00Z", kind: "REVERSAL", reverses: "e2", lines: [["food", "ARS", "-300", "-300"], ["bank", "ARS", "300", "300"]] });
    const report = cashFlow({ accounts, entries: [lunch, reversal], from: "2026-03-01", to: "2026-03-31", functional: ARS });
    expect(report.total).toEqual({ inflow: "0.00", outflow: "0.00", net: "0.00" });
  });

  it("takes a reversed income back out of the inflow", () => {
    const reversal = entry({ id: "e3", seq: 3, at: "2026-02-11T15:00:00Z", kind: "REVERSAL", reverses: "e1", lines: [["salary", "ARS", "1000", "1000"], ["bank", "ARS", "-1000", "-1000"]] });
    const report = cashFlow({ accounts, entries: [salary, reversal], from: "2026-02-01", to: "2026-02-28", functional: ARS });
    expect(report.total).toEqual({ inflow: "0.00", outflow: "0.00", net: "0.00" });
  });

  it("does not count a transfer between own accounts", () => {
    const transfer = entry({ id: "e6", seq: 6, at: "2026-03-09T15:00:00Z", lines: [["bank2", "ARS", "50", "50"], ["bank", "ARS", "-50", "-50"]] });
    const report = cashFlow({ accounts, entries: [transfer], from: "2026-03-01", to: "2026-03-31", functional: ARS });
    expect(report.total).toEqual({ inflow: "0.00", outflow: "0.00", net: "0.00" });
  });
});
