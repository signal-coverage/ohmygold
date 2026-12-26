import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_USD } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { netWorth } from "@/lib/testing/reports";
import { NetWorthScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/net-worth"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => void vi.useRealTimers());

const setup = (handlers: ApiHandlers = {}) => renderInLedger(<NetWorthScreen />, { "account.list": () => ACCOUNTS, "report.netWorth": () => netWorth(), ...handlers });

describe("net worth report", () => {
  it("shows one block per currency, in order, each with its balances and its total", async () => {
    const { inputsOf } = await setup();
    const pesos = await screen.findByRole("table", { name: "Patrimonio neto en ARS" });
    expect(screen.getAllByRole("table").map((table) => table.getAttribute("aria-label"))).toEqual(["Patrimonio neto en ARS", "Patrimonio neto en USD"]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["ARS", "USD"]);
    expect(within(pesos).getByRole("row", { name: /Bank/ })).toHaveTextContent("Activo1.000,00");
    expect(within(pesos).getByRole("row", { name: /^Total/ })).toHaveTextContent("1.000,00");
    const dollars = screen.getByRole("table", { name: "Patrimonio neto en USD" });
    expect(within(dollars).getByRole("row", { name: /Dollars/ })).toHaveTextContent("10,00");
    expect(within(dollars).getByRole("row", { name: /^Total/ })).toHaveTextContent("10,00");
    expect(screen.getByText("Saldos al 23 dic 2026, 15:00.")).toBeInTheDocument();
    expect(inputsOf("report.netWorth")).toEqual([{ ledgerId: LEDGER_A }]);
  });

  it("shows each balance with the decimals of its currency", async () => {
    const report = netWorth({
      currencies: [{ currency: "BTC", lines: [{ accountId: BANK_USD.id, name: "Bitcoin", kind: "ASSET", balance: "0.00000001" }], total: "0.00000001" }],
    });
    await renderInLedger(
      <NetWorthScreen />,
      { "account.list": () => ACCOUNTS, "report.netWorth": () => report },
      { currencies: [{ code: "BTC", kind: "CRYPTO", scale: 8 }] },
    );
    const table = await screen.findByRole("table", { name: "Patrimonio neto en BTC" });
    expect(within(table).getByRole("row", { name: /^Total/ })).toHaveTextContent("0,00000001");
  });

  it("values nothing: no currency to choose, no rates and nothing left out", async () => {
    await setup();
    await screen.findByRole("table", { name: "Patrimonio neto en ARS" });
    expect(screen.queryByRole("button", { name: /Moneda/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/tipo de cambio/i)).not.toBeInTheDocument();
  });

  it("asks for the end of the day and the recording day of the link", async () => {
    nav.reset("to=2026-11-30&recorded=2026-12-01");
    const { inputsOf } = await setup();
    expect(await screen.findByText(/Según lo registrado al final del 1 dic 2026\./)).toBeInTheDocument();
    expect(inputsOf("report.netWorth")).toEqual([{ ledgerId: LEDGER_A, asOf: "2026-11-30T23:59:59.999Z", recordedUpTo: "2026-12-02T02:59:59.999Z" }]);
  });

  it("says when there is nothing, and when it failed", async () => {
    await setup({ "report.netWorth": () => netWorth({ currencies: [] }) });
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
