import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { incomeExpense, type TestIncomeExpense } from "@/lib/testing/reports";
import { IncomeExpenseScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/income-expense"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset("from=2026-11-01&to=2026-12-31");
});
afterEach(() => void vi.useRealTimers());

const setup = (over: Partial<TestIncomeExpense> = {}) =>
  renderInLedger(<IncomeExpenseScreen />, { "account.list": () => ACCOUNTS, "report.incomeExpense": () => incomeExpense(over) });
const rowsOf = (table: HTMLElement) => within(table).getAllByRole("row").slice(1);
const nameOf = (row: HTMLElement) => within(row).getByRole("rowheader").textContent;
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

describe("income and expense report", () => {
  it("shows one block per currency, asked for without a currency", async () => {
    const { inputsOf } = await setup();
    expect(await screen.findAllByRole("heading", { level: 2 })).toHaveLength(2);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["ARS", "USD"]);
    const months = screen.getByRole("table", { name: "Por mes en ARS" });
    expect(cells(within(months).getByRole("row", { name: /nov 2026/ }))).toEqual(["2.000,00", "0,00", "+2.000,00"]);
    expect(cells(within(months).getByRole("row", { name: /^Total/ }))).toEqual(["2.000,00", "150,25", "+1.849,75"]);
    expect(cells(within(screen.getByRole("table", { name: "Por mes en USD" })).getByRole("row", { name: /^Total/ }))).toEqual(["200,00", "0,00", "+200,00"]);
    expect(screen.queryByRole("button", { name: /Moneda/ })).not.toBeInTheDocument();
    expect(screen.getByText(/^Cada moneda por separado/)).toBeInTheDocument();
    expect(inputsOf("report.incomeExpense")).toEqual([{ ledgerId: LEDGER_A, from: "2026-11-01", to: "2026-12-31" }]);
  });

  it("shows each category by month, then the unreconciled difference apart from the totals", async () => {
    await setup();
    const rows = rowsOf(await screen.findByRole("table", { name: "Por categoría en ARS" }));
    expect(rows.map(nameOf)).toEqual(["Salary", "Total de ingresos", "Food", "Total de gastos", "Neto", "Diferencia sin conciliar"]);
    expect(cells(rows[0]!)).toEqual(["2.000,00", "0,00", "2.000,00"]);
    expect(cells(rows[3]!)).toEqual(["0,00", "150,25", "150,25"]);
    expect(cells(rows[4]!)).toEqual(["+2.000,00", "-150,25", "+1.849,75"]);
    expect(cells(rows[5]!)).toEqual(["0,00", "-1.000,00", "-1.000,00"]);
  });

  it("has no unreconciled line in a currency without adjustments", async () => {
    await setup();
    const rows = rowsOf(await screen.findByRole("table", { name: "Por categoría en USD" }));
    expect(rows.map(nameOf)).toEqual(["Salary", "Total de ingresos", "Total de gastos", "Neto"]);
  });

  it("shows the difference of a period that only had an adjustment", async () => {
    await setup({
      currencies: [
        {
          currency: "ARS",
          months: [{ month: "2026-12", income: "0", expense: "0", net: "0" }],
          categories: [],
          totals: { income: "0", expense: "0", net: "0" },
          unreconciled: { byMonth: { "2026-12": "-1000" }, total: "-1000" },
        },
      ],
    });
    const table = await screen.findByRole("table", { name: "Por categoría en ARS" });
    expect(cells(within(table).getByRole("row", { name: /^Diferencia sin conciliar/ }))).toEqual(["-1.000,00", "-1.000,00"]);
    expect(screen.queryByText("No hubo ingresos ni gastos en este período")).not.toBeInTheDocument();
  });

  it("says when nothing was earned or spent", async () => {
    await setup({ currencies: [] });
    expect(await screen.findByText("No hubo ingresos ni gastos en este período")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
