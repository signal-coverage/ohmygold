import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_EUR, SALARY } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { RouterOutputs } from "@/lib/trpc/client";
import { BridgeScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/bridge"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset("from=2026-12-01&to=2026-12-31&currency=ARS");
});
afterEach(() => void vi.useRealTimers());

type Bridge = RouterOutputs["report"]["bridge"];
const BRIDGE: Bridge = {
  from: "2026-12-01",
  to: "2026-12-31",
  currency: "ARS",
  closingAt: "2026-12-23T15:00:00.000Z",
  opening: "1000.00",
  closing: "1840.00",
  lines: { income: "900.00", expenses: "100.00", realizedFx: "-10.00", equityAndOpening: "0.00", unrealizedFxChange: "50.00" },
  reconciles: true,
  complete: true,
  unvalued: [],
};
const DISPLAYED: Bridge = { ...BRIDGE, currency: "USD", lines: { ...BRIDGE.lines, translationDifference: "-3.00" } };
const setup = (bridge: Bridge) => renderInLedger(<BridgeScreen />, { "account.list": () => ACCOUNTS, "report.bridge": () => bridge });
const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => [within(row).getByRole("rowheader").textContent, within(row).getByRole("cell").textContent]);

describe("net worth bridge", () => {
  it("shows each line with its direction, and closes a running period at the moment the report says", async () => {
    const { inputsOf } = await setup(BRIDGE);
    expect(rowsOf(await screen.findByRole("table", { name: "Variación del patrimonio" }))).toEqual([
      ["Patrimonio neto al final del 30 nov 2026", "1.000,00"],
      ["Ingresos", "+900,00"],
      ["Gastos", "-100,00"],
      ["Diferencia de cambio realizada", "-10,00"],
      ["Saldos iniciales y capital", "0,00"],
      ["Variación por diferencia de cambio no realizada", "+50,00"],
      ["Patrimonio neto al 23 dic 2026, 15:00", "1.840,00"],
    ]);
    expect(screen.getByText("La contabilidad cierra (moneda funcional)")).toBeInTheDocument();
    expect(screen.getByText(/Los tipos de cambio provienen de "manual" y tienen como máximo 7 días de antigüedad\./)).toBeInTheDocument();
    expect(inputsOf("report.bridge")).toEqual([{ ledgerId: LEDGER_A, from: "2026-12-01", to: "2026-12-31", displayCurrency: "ARS" }]);
  });

  it("adds the translation difference in another currency", async () => {
    await setup(DISPLAYED);
    expect(rowsOf(await screen.findByRole("table", { name: "Variación del patrimonio" }))).toContainEqual(["Diferencia de conversión", "-3,00"]);
  });

  it.each([BRIDGE, DISPLAYED])("shows an error and no figure at all when it does not reconcile", async (bridge) => {
    await setup({ ...bridge, reconciles: false });
    expect(await screen.findByRole("alert")).toHaveTextContent("La conciliación no cierra");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/1.840/)).not.toBeInTheDocument();
    expect(screen.queryByText(/La contabilidad cierra/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Verificar la contabilidad" })).toHaveAttribute("href", `/l/${LEDGER_A}/audit`);
  });

  it("marks what a flow without a value is missing from, and does not call that verified", async () => {
    await setup({
      ...DISPLAYED,
      lines: { ...DISPLAYED.lines, income: "0.00", translationDifference: null },
      complete: false,
      unvalued: [{ accountId: SALARY.id, currency: "ARS", at: "2026-12-05T15:00:00.000Z", reason: "RATE_NOT_FOUND" }],
    });
    const table = await screen.findByRole("table", { name: "Variación del patrimonio" });
    for (const name of [/^Ingresos/, /^Gastos/, /^Diferencia de cambio realizada/, /^Saldos iniciales y capital/, /^Patrimonio neto al final/, /^Patrimonio neto al 23/]) {
      expect(within(within(table).getByRole("rowheader", { name })).getByText("Incompleto")).toBeInTheDocument();
    }
    expect(rowsOf(table)).toContainEqual(["Variación por diferencia de cambio no realizada", "+50,00"]);
    expect(rowsOf(table)).toContainEqual(["Diferencia de conversión", "No disponible: algo de este período no se pudo valuar"]);
    expect(screen.queryByText(/La contabilidad cierra/)).not.toBeInTheDocument();
    expect(screen.getByText("Se muestra la conciliación solo de la parte valuada")).toBeInTheDocument();
    expect(await screen.findByText(/^Salary: no hay/)).toBeInTheDocument();
  });

  it("says what is not available when a holding could not be valued, and which one", async () => {
    await setup({
      ...DISPLAYED,
      lines: { ...DISPLAYED.lines, unrealizedFxChange: null, translationDifference: null },
      reconciles: false,
      complete: false,
      unvalued: [{ accountId: BANK_EUR.id, currency: "EUR", at: "2026-12-23T15:00:00.000Z", reason: "RATE_NOT_FOUND" }],
    });
    const table = await screen.findByRole("table", { name: "Variación del patrimonio" });
    const missing = "No disponible: algo de este período no se pudo valuar";
    expect(rowsOf(table)).toEqual(
      expect.arrayContaining([
        ["Variación por diferencia de cambio no realizada", missing],
        ["Diferencia de conversión", missing],
      ]),
    );
    expect(within(table).getAllByText("Incompleto")).toHaveLength(6);
    expect(screen.queryByText(/La contabilidad cierra/)).not.toBeInTheDocument();
    expect(screen.getByText("No se pudo comprobar si la contabilidad cierra")).toBeInTheDocument();
    // The API does not say which of the two currencies lacked the rate.
    expect(await screen.findByText("Euros (EUR): no hay un tipo de cambio EUR/ARS o EUR/USD al 23 dic 2026, 15:00 o antes.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agregar tipo de cambio EUR/ARS" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Agregar tipo de cambio EUR/USD" })).toBeInTheDocument();
  });
});
