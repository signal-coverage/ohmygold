import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, FOOD, SPENDING } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { statement, type TestStatement } from "@/lib/testing/reports";
import { choose } from "@/lib/testing/user";
import { StatementScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/statement"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => void vi.useRealTimers());

const setup = (answer: TestStatement = statement()) => renderInLedger(<StatementScreen />, { "account.list": () => ACCOUNTS, "report.statement": () => answer });

/** The opening balance, the lines and the closing one. */
const rowsOf = (table: HTMLElement) => within(table).getAllByRole("row").slice(1);

describe("account statement", () => {
  it("asks for an account first", async () => {
    const { inputsOf } = await setup();
    expect(await screen.findByText("Elija una cuenta para ver su extracto")).toBeInTheDocument();
    expect(inputsOf("report.statement")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Actualizar informe" }));
    expect(await screen.findByText("Elija una cuenta.")).toBeInTheDocument();
    await choose("Cuenta", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Actualizar informe" }));
    expect(await screen.findByRole("table", { name: "Extracto de Bank (ARS)" })).toBeInTheDocument();
    expect(inputsOf("report.statement")).toEqual([{ ledgerId: LEDGER_A, accountId: BANK_ARS.id, to: "2026-12-23" }]);
  });

  it("shows the running balance in the account's currency and no other", async () => {
    nav.reset(`account=${BANK_USD.id}&from=2026-12-01`);
    await setup();
    const table = await screen.findByRole("table", { name: "Extracto de Dollars (USD)" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Fecha", "Operación", "Importe (USD)", "Saldo (USD)"]);
    const rows = rowsOf(table);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("Saldo inicial1.000,00");
    expect(rows[1]).toHaveTextContent("5 dic 2026Movement 4Gasto-250,00750,00");
    expect(rows[2]).toHaveTextContent("5 dic 2026Movement 5Ingreso+100,00850,00");
    expect(rows[3]).toHaveTextContent("Saldo final850,00");
    expect(screen.queryByText(/contable|tipo de cambio/i)).not.toBeInTheDocument();
  });

  it("shows both rows of a reversed pair", async () => {
    nav.reset(`account=${BANK_USD.id}`);
    const spent = statement().lines[0]!;
    const undone = { ...spent, seq: 5, kind: "REVERSAL" as const, type: "REVERSAL", description: "Wrong amount", date: "2026-12-06", amount: "250", running: "1000" };
    await setup(statement({ lines: [spent, undone], closing: "1000" }));
    const rows = rowsOf(await screen.findByRole("table", { name: "Extracto de Dollars (USD)" }));
    expect(rows[1]).toHaveTextContent("Movement 4Gasto-250,00750,00");
    expect(rows[2]).toHaveTextContent("6 dic 2026Wrong amountAnulación+250,001.000,00");
  });

  it.each([
    ["a category", FOOD],
    ["the account where spending is posted", SPENDING],
  ])("does not offer %s, which has no currency to add up in", async (_, account) => {
    nav.reset(`account=${account.id}`);
    const { inputsOf } = await setup();
    expect(await screen.findByText("Elija una cuenta para ver su extracto")).toBeInTheDocument();
    expect(inputsOf("report.statement")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: /Cuenta/ }));
    expect(screen.getByRole("option", { name: "Bank (ARS)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: account.name })).not.toBeInTheDocument();
  });

  it("says when there were no movements, and still shows the balance", async () => {
    nav.reset(`account=${BANK_USD.id}`);
    await setup(statement({ lines: [], closing: "1000" }));
    expect(await screen.findByText("No hubo movimientos en este período.")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Saldo final/ })).toHaveTextContent("1.000,00");
  });
});
