import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, FOOD, FX_GAIN, SALARY } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { RouterOutputs } from "@/lib/trpc/client";
import { IncomeExpenseScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/income-expense"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset("from=2026-11-01&to=2026-12-31&currency=USD");
});
afterEach(() => void vi.useRealTimers());

type Report = RouterOutputs["report"]["incomeExpense"];
const REPORT: Report = {
  from: "2026-11-01",
  to: "2026-12-31",
  displayCurrency: "USD",
  basis: { rateSource: "manual", maxAgeMs: 7 * 24 * 3600 * 1000, valuation: "rate at each entry date" },
  months: [
    { month: "2026-11", income: "2000.00", expense: "0.00", net: "2000.00" },
    { month: "2026-12", income: "0.00", expense: "150.25", net: "-150.25" },
  ],
  categories: [
    { accountId: SALARY.id, name: "Salary", kind: "INCOME", byMonth: { "2026-11": "2000.00" }, total: "2000.00" },
    { accountId: FOOD.id, name: "Food", kind: "EXPENSE", byMonth: { "2026-12": "150.25" }, total: "150.25" },
  ],
  realizedFx: { byMonth: { "2026-12": "-7.50" }, total: "-7.50" },
  totals: { income: "2000.00", expense: "150.25", net: "1849.75" },
  complete: true,
  unvalued: [],
};
const setup = (over: Partial<Report> = {}) => renderInLedger(<IncomeExpenseScreen />, { "account.list": () => ACCOUNTS, "report.incomeExpense": () => ({ ...REPORT, ...over }) });
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

describe("income and expense report", () => {
  it("shows each category by month, then realized FX on its own line below them", async () => {
    const { inputsOf } = await setup();
    const table = await screen.findByRole("table", { name: "By category" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByRole("rowheader").textContent)).toEqual(["Salary", "Total income", "Food", "Total expense", "Net, before realized FX", "Realized FX"]);
    expect(cells(rows[0]!)).toEqual(["2,000.00", "0.00", "2,000.00"]);
    expect(cells(rows[4]!)).toEqual(["+2,000.00", "-150.25", "+1,849.75"]);
    expect(cells(rows[5]!)).toEqual(["0.00", "-7.50", "-7.50"]);
    expect(inputsOf("report.incomeExpense")).toEqual([{ ledgerId: LEDGER_A, from: "2026-11-01", to: "2026-12-31", displayCurrency: "USD" }]);
  });

  it("shows the months with their totals, and the basis", async () => {
    await setup();
    const months = await screen.findByRole("table", { name: "By month" });
    expect(cells(within(months).getByRole("row", { name: /Nov 2026/ }))).toEqual(["2,000.00", "0.00", "+2,000.00"]);
    expect(cells(within(months).getByRole("row", { name: /^Total/ }))).toEqual(["2,000.00", "150.25", "+1,849.75"]);
    expect(screen.getByText(/In USD\. Each operation is valued at the rate of its own date\. Rates come from "manual"/)).toBeInTheDocument();
  });

  it("marks every line and month that leaves something out, and never shows it as zero", async () => {
    await setup({
      categories: [REPORT.categories[0]!, { ...REPORT.categories[1]!, byMonth: {}, total: "0.00" }],
      complete: false,
      unvalued: [{ accountId: FOOD.id, currency: "ARS", at: "2026-12-05T13:00:00.000Z", reason: "RATE_STALE" }],
    });
    const table = await screen.findByRole("table", { name: "By category" });
    const food = within(table).getByRole("row", { name: /Food/ });
    expect(within(food).getByText("Incomplete")).toBeInTheDocument();
    expect(cells(food)[1]).toBe("Not valued");
    for (const name of [/Total expense/, /Net, before/]) expect(within(within(table).getByRole("row", { name })).getByText("Incomplete")).toBeInTheDocument();
    for (const name of [/Salary/, /Total income/, /^Realized FX/]) expect(within(within(table).getByRole("row", { name })).queryByText("Incomplete")).not.toBeInTheDocument();
    const months = screen.getByRole("table", { name: "By month" });
    expect(within(within(months).getByRole("row", { name: /Dec 2026/ })).getByText("Incomplete")).toBeInTheDocument();
    expect(within(within(months).getByRole("row", { name: /Nov 2026/ })).queryByText("Incomplete")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add ARS/USD rate" })).toBeInTheDocument();
  });

  it("marks realized FX when that is what could not be valued", async () => {
    await setup({ complete: false, unvalued: [{ accountId: FX_GAIN.id, currency: "ARS", at: "2026-12-05T13:00:00.000Z", reason: "RATE_NOT_FOUND" }] });
    const table = await screen.findByRole("table", { name: "By category" });
    expect(within(within(table).getByRole("row", { name: /^Realized FX/ })).getByText("Incomplete")).toBeInTheDocument();
    expect(within(within(table).getByRole("row", { name: /Total expense/ })).queryByText("Incomplete")).not.toBeInTheDocument();
  });

  it("says when nothing was earned or spent", async () => {
    await setup({ categories: [], realizedFx: { byMonth: {}, total: "0.00" } });
    expect(await screen.findByText("Nothing was earned or spent in this period")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
