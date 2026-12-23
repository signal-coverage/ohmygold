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
    expect(rowsOf(await screen.findByRole("table", { name: "Net worth bridge" }))).toEqual([
      ["Net worth at the end of Nov 30, 2026", "1,000.00"],
      ["Income", "+900.00"],
      ["Expenses", "-100.00"],
      ["Realized FX", "-10.00"],
      ["Opening balances and equity", "0.00"],
      ["Unrealized FX change", "+50.00"],
      ["Net worth at Dec 23, 2026, 12:00", "1,840.00"],
    ]);
    expect(screen.getByText("Books reconcile (functional currency)")).toBeInTheDocument();
    expect(screen.getByText(/Rates come from "manual" and are at most 7 days old\./)).toBeInTheDocument();
    expect(inputsOf("report.bridge")).toEqual([{ ledgerId: LEDGER_A, from: "2026-12-01", to: "2026-12-31", displayCurrency: "ARS" }]);
  });

  it("adds the translation difference in another currency", async () => {
    await setup(DISPLAYED);
    expect(rowsOf(await screen.findByRole("table", { name: "Net worth bridge" }))).toContainEqual(["Translation difference", "-3.00"]);
  });

  it.each([BRIDGE, DISPLAYED])("shows an error and no figure at all when it does not reconcile", async (bridge) => {
    await setup({ ...bridge, reconciles: false });
    expect(await screen.findByRole("alert")).toHaveTextContent("The bridge does not reconcile");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/1,840/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Books reconcile/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check the books" })).toHaveAttribute("href", `/l/${LEDGER_A}/audit`);
  });

  it("marks what a flow without a value is missing from, and does not call that verified", async () => {
    await setup({
      ...DISPLAYED,
      lines: { ...DISPLAYED.lines, income: "0.00", translationDifference: null },
      complete: false,
      unvalued: [{ accountId: SALARY.id, currency: "ARS", at: "2026-12-05T15:00:00.000Z", reason: "RATE_NOT_FOUND" }],
    });
    const table = await screen.findByRole("table", { name: "Net worth bridge" });
    for (const name of [/^Income/, /^Expenses/, /^Realized FX/, /^Opening balances and equity/, /^Net worth at the end/, /^Net worth at Dec/]) {
      expect(within(within(table).getByRole("rowheader", { name })).getByText("Incomplete")).toBeInTheDocument();
    }
    expect(rowsOf(table)).toContainEqual(["Unrealized FX change", "+50.00"]);
    expect(rowsOf(table)).toContainEqual(["Translation difference", "Not available: something in this period could not be valued"]);
    expect(screen.queryByText(/Books reconcile/)).not.toBeInTheDocument();
    expect(screen.getByText("Reconciliation shown for the valued part only")).toBeInTheDocument();
    expect(await screen.findByText(/^Salary: there is no/)).toBeInTheDocument();
  });

  it("says what is not available when a holding could not be valued, and which one", async () => {
    await setup({
      ...DISPLAYED,
      lines: { ...DISPLAYED.lines, unrealizedFxChange: null, translationDifference: null },
      reconciles: false,
      complete: false,
      unvalued: [{ accountId: BANK_EUR.id, currency: "EUR", at: "2026-12-23T15:00:00.000Z", reason: "RATE_NOT_FOUND" }],
    });
    const table = await screen.findByRole("table", { name: "Net worth bridge" });
    const missing = "Not available: something in this period could not be valued";
    expect(rowsOf(table)).toEqual(
      expect.arrayContaining([
        ["Unrealized FX change", missing],
        ["Translation difference", missing],
      ]),
    );
    expect(within(table).getAllByText("Incomplete")).toHaveLength(6);
    expect(screen.queryByText(/Books reconcile/)).not.toBeInTheDocument();
    expect(screen.getByText("Whether the books reconcile could not be checked")).toBeInTheDocument();
    // The API does not say which of the two currencies lacked the rate.
    expect(await screen.findByText("Euros (EUR): there is no EUR/ARS or EUR/USD rate on or before Dec 23, 2026, 12:00.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add EUR/ARS rate" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add EUR/USD rate" })).toBeInTheDocument();
  });
});
