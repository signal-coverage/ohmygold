import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { CashFlowScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/cash-flow"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset("from=2026-12-01&recorded=2026-12-20");
});
afterEach(() => void vi.useRealTimers());

describe("cash flow report", () => {
  it("shows what came in and went out each month, in the functional currency whatever the reader's is", async () => {
    const { inputsOf } = await renderInLedger(
      <CashFlowScreen />,
      { "report.cashFlow": () => ({ currency: "ARS", months: [{ month: "2026-12", inflow: "1000.00", outflow: "250.00", net: "750.00" }], total: { inflow: "1000.00", outflow: "250.00", net: "750.00" } }) },
      { displayCurrency: "USD" },
    );
    const table = await screen.findByRole("table", { name: "Flujo de fondos por mes" });
    expect(within(table).getByRole("row", { name: /dic 2026/ })).toHaveTextContent("1.000,00250,00+750,00");
    expect(within(table).getByRole("columnheader", { name: "Entradas (ARS)" })).toBeInTheDocument();
    expect(screen.getByText(/En ARS, la moneda de la contabilidad, al tipo de cambio con el que se registró cada operación\..* Según lo registrado al final del 20 dic 2026\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Moneda/ })).not.toBeInTheDocument();
    expect(inputsOf("report.cashFlow")).toEqual([{ ledgerId: LEDGER_A, from: "2026-12-01", to: "2026-12-23", recordedUpTo: "2026-12-21T02:59:59.999Z" }]);
  });
});
