import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { cashFlow, type TestCashFlow } from "@/lib/testing/reports";
import { CashFlowScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/cash-flow"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset("from=2026-11-01&to=2026-12-31&recorded=2026-12-20");
});
afterEach(() => void vi.useRealTimers());

const setup = (over: Partial<TestCashFlow> = {}) => renderInLedger(<CashFlowScreen />, { "report.cashFlow": () => cashFlow(over) }, { displayCurrency: "USD" });
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((cell) => cell.textContent);

describe("cash flow report", () => {
  it("shows one block per currency, each month from its opening balance to its closing one, and a total", async () => {
    const { inputsOf } = await setup();
    expect((await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent)).toEqual(["ARS", "USD"]);
    const table = screen.getByRole("table", { name: "Flujo de fondos en ARS" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Mes",
      "Saldo inicial (ARS)",
      "Entradas (ARS)",
      "Salidas (ARS)",
      "Neto (ARS)",
      "Conversiones (ARS)",
      "Ajustes y saldos iniciales (ARS)",
      "Saldo final (ARS)",
    ]);
    expect(cells(within(table).getByRole("row", { name: /nov 2026/ }))).toEqual(["500,00", "2.000,00", "0,00", "+2.000,00", "0,00", "0,00", "2.500,00"]);
    expect(cells(within(table).getByRole("row", { name: /dic 2026/ }))).toEqual(["2.500,00", "0,00", "150,25", "-150,25", "-1.200,00", "-100,00", "1.049,75"]);
    expect(cells(within(table).getByRole("row", { name: /^Total/ }))).toEqual(["500,00", "2.000,00", "150,25", "+1.849,75", "-1.200,00", "-100,00", "1.049,75"]);
    const dollars = screen.getByRole("table", { name: "Flujo de fondos en USD" });
    expect(cells(within(dollars).getByRole("row", { name: /^Total/ }))).toEqual(["0,00", "0,00", "0,00", "0,00", "+10,00", "0,00", "10,00"]);
    expect(screen.queryByRole("button", { name: /Moneda/ })).not.toBeInTheDocument();
    expect(inputsOf("report.cashFlow")).toEqual([{ ledgerId: LEDGER_A, from: "2026-11-01", to: "2026-12-31", recordedUpTo: "2026-12-21T02:59:59.999Z" }]);
  });

  it("says that money came in net of withholdings and that nothing is converted", async () => {
    await setup();
    expect(
      await screen.findByText("Cada moneda por separado, sin convertir. Entradas es lo que llegó a sus cuentas, ya descontadas las retenciones. Según lo registrado al final del 20 dic 2026."),
    ).toBeInTheDocument();
  });

  it("says when there was no money to report", async () => {
    await setup({ currencies: [] });
    expect(await screen.findByText("No hubo saldo ni movimientos en este período")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
