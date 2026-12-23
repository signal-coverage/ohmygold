import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { netWorth, partialNetWorth } from "@/lib/testing/reports";
import { NetWorthScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/net-worth"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => void vi.useRealTimers());

const setup = (handlers: ApiHandlers = {}) => renderInLedger(<NetWorthScreen />, { "account.list": () => ACCOUNTS, "report.netWorth": () => netWorth(), ...handlers });

describe("net worth report", () => {
  it("values each balance, shows the rate used, the total and the basis", async () => {
    const { inputsOf } = await setup();
    const table = await screen.findByRole("table", { name: "Patrimonio neto" });
    const dollars = within(table).getByRole("row", { name: /Dollars/ });
    expect(dollars).toHaveTextContent("10,00 USD");
    expect(dollars).toHaveTextContent("1 USD = 1.250,5 ARS");
    expect(dollars).toHaveTextContent("12.505,00");
    expect(within(table).getByRole("row", { name: /^Total/ })).toHaveTextContent("13.505,00");
    expect(screen.getByText(/Valuado al tipo de cambio de cierre del 23 dic 2026, 15:00\. Los tipos de cambio provienen de "manual"/)).toBeInTheDocument();
    expect(inputsOf("report.netWorth")).toEqual([{ ledgerId: LEDGER_A, displayCurrency: "ARS" }]);
  });

  it("asks for the end of the day and the recording day of the link", async () => {
    nav.reset("to=2026-11-30&currency=USD&recorded=2026-12-01");
    const { inputsOf } = await setup();
    expect(await screen.findByText(/Según lo registrado al final del 1 dic 2026\./)).toBeInTheDocument();
    expect(inputsOf("report.netWorth")).toEqual([
      { ledgerId: LEDGER_A, displayCurrency: "USD", asOf: "2026-11-30T23:59:59.999Z", recordedUpTo: "2026-12-02T02:59:59.999Z" },
    ]);
  });

  it("marks what could not be valued in its row and in the total", async () => {
    await setup({ "report.netWorth": () => partialNetWorth() });
    const table = await screen.findByRole("table", { name: "Patrimonio neto" });
    expect(within(within(table).getByRole("row", { name: /Dollars/ })).getByText("Sin valuar")).toBeInTheDocument();
    expect(within(within(table).getByRole("row", { name: /^Total/ })).getByText("Incompleto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agregar tipo de cambio USD/ARS" })).toBeInTheDocument();
  });

  it("says when there is nothing, and when it failed", async () => {
    await setup({ "report.netWorth": () => netWorth({ lines: [], total: "0.00" }) });
    expect(await screen.findByText("Ninguna cuenta tenía saldo entonces.")).toBeInTheDocument();
  });

  it("explains a failure and keeps the options", async () => {
    await setup({
      "report.netWorth": () => {
        throw new Error("Failed to fetch");
      },
    });
    expect(await screen.findByText("No se pudo cargar el informe")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actualizar informe" })).toBeInTheDocument();
  });
});
