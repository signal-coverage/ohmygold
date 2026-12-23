import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, CARD_ARS, CLEARING_USD, OPENING, SALARY, SYSTEM_ACCOUNTS, account } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { NOW, balance, netWorth, partialNetWorth } from "@/lib/testing/reports";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { DashboardScreen } from ".";

const LINES = [
  balance(BANK_ARS, "1000"),
  balance(BANK_USD, "10", "12000"),
  balance(CLEARING_USD, "3", "3600"),
  balance(CARD_ARS, "-500.5"),
  balance(OPENING, "-13000"),
  balance(SALARY, "-99"),
];

const setup = (handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(
    <DashboardScreen />,
    {
      "account.list": () => ACCOUNTS,
      "rate.list": () => [],
      "report.netWorth": () => netWorth(),
      "report.balances": () => ({ asOf: NOW, lines: LINES }),
      ...handlers,
    },
    ledger,
  );

const card = () => screen.findByRole("region", { name: "Net worth" });

describe("net worth", () => {
  it("shows the total with what it rests on: the rate source, the closing rate and the moment", async () => {
    await setup();
    const region = await card();
    expect(region).toHaveTextContent("13,505.00 ARS");
    expect(region).toHaveTextContent('Valued at the closing rate of Dec 23, 2026, 12:00. Rates come from "manual" and are at most 7 days old.');
    expect(within(region).queryByText("Incomplete")).not.toBeInTheDocument();
  });

  it("is in the currency the report says, with that currency's decimals", async () => {
    await setup(
      { "report.netWorth": () => netWorth({ displayCurrency: "BTC", total: "0.01000000" }) },
      {
        displayCurrency: "BTC",
        currencies: [
          { code: "ARS", kind: "FIAT", scale: 2 },
          { code: "USD", kind: "FIAT", scale: 2 },
          { code: "BTC", kind: "CRYPTO", scale: 8 },
        ],
      },
    );
    expect(await card()).toHaveTextContent("0.01000000 BTC");
  });

  it("never shows a partial total alone: it lists what is missing, why, and where to add the rate", async () => {
    await setup({ "report.netWorth": () => partialNetWorth() });
    expect(within(await card()).getByText("Incomplete")).toBeInTheDocument();
    expect(screen.getByText("Incomplete: 1 amount could not be valued")).toBeInTheDocument();
    expect(await screen.findByText("Dollars (USD): there is no USD/ARS rate on or before Dec 23, 2026, 12:00.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add USD/ARS rate" })).toHaveAttribute("href", `/l/${LEDGER_A}/rates?base=USD&quote=ARS&at=${encodeURIComponent(NOW)}`);
  });

  it("says when the rate is there but too old", async () => {
    await setup({ "report.netWorth": () => partialNetWorth({ unvalued: [{ accountId: BANK_USD.id, currency: "USD", at: NOW, reason: "RATE_STALE" }] }) });
    expect(await screen.findByText("Dollars (USD): the latest USD/ARS rate is too old for Dec 23, 2026, 12:00.")).toBeInTheDocument();
  });

  it("does not send a viewer to a form they cannot use", async () => {
    await setup({ "report.netWorth": () => partialNetWorth() }, { role: "VIEWER" });
    expect(await screen.findByRole("button", { name: "Add USD/ARS rate" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: "Add USD/ARS rate" })).not.toBeInTheDocument();
  });

  it("keeps the balances when only the valuation fails", async () => {
    await setup({
      "report.netWorth": () => {
        throw apiError("Boom", { code: "INTERNAL_SERVER_ERROR" });
      },
    });
    expect(await screen.findByText("Net worth could not be loaded")).toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Assets" })).toBeInTheDocument();
  });
});

describe("balances", () => {
  it("groups the user's accounts by kind, in their own currency and with their book value", async () => {
    await setup();
    const assets = await screen.findByRole("table", { name: "Assets" });
    expect(within(assets).getByRole("columnheader", { name: "Book value (ARS)" })).toBeInTheDocument();
    const dollars = within(assets).getByRole("row", { name: /Dollars/ });
    expect(dollars).toHaveTextContent("10.00 USD");
    expect(dollars).toHaveTextContent("12,000.00");
    expect(within(screen.getByRole("table", { name: "Liabilities" })).getByRole("row", { name: /Card/ })).toHaveTextContent("-500.50 ARS");
  });

  it("leaves out categories and the accounts of the posting rules", async () => {
    await setup();
    await screen.findByRole("table", { name: "Assets" });
    for (const name of [/Clearing/, /Opening Balances/, /Salary/]) expect(screen.queryByText(name)).not.toBeInTheDocument();
  });

  it("hides a closed account at zero, and only then", async () => {
    const old = account(40, { name: "Old", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    const odd = account(41, { name: "Odd", kind: "ASSET", currency: "ARS", status: "CLOSED" });
    await setup({ "account.list": () => [...ACCOUNTS, old, odd], "report.balances": () => ({ asOf: NOW, lines: [balance(old, "0"), balance(odd, "0", "0.01")] }) });
    expect(await screen.findByRole("rowheader", { name: /Odd/ })).toBeInTheDocument();
    expect(screen.queryByText(/^Old/)).not.toBeInTheDocument();
  });
});

describe("a ledger with nothing recorded", () => {
  const EMPTY = { "report.balances": () => ({ asOf: NOW, lines: [] }), "report.netWorth": () => netWorth({ lines: [], total: "0.00" }) };

  it("shows the first steps in order", async () => {
    await setup({ ...EMPTY, "account.list": () => SYSTEM_ACCOUNTS });
    const steps = within(await screen.findByRole("list", { name: "First steps" })).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(within(steps[0]!).getByRole("link", { name: "Create your accounts" })).toHaveAttribute("href", `/l/${LEDGER_A}/accounts`);
    expect(within(steps[1]!).getByRole("link", { name: "Add an exchange rate" })).toHaveAttribute("href", `/l/${LEDGER_A}/rates`);
    expect(within(steps[2]!).getByRole("link", { name: "Record an opening balance" })).toHaveAttribute("href", `/l/${LEDGER_A}/operations/new`);
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Net worth" })).not.toBeInTheDocument();
  });

  it("marks what is already done", async () => {
    await setup({ ...EMPTY, "rate.list": () => [{ id: "r" }] });
    const steps = within(await screen.findByRole("list", { name: "First steps" })).getAllByRole("listitem");
    expect(within(steps[0]!).getByText("Done")).toBeInTheDocument();
    expect(await within(steps[1]!).findByText("Done")).toBeInTheDocument();
    expect(within(steps[2]!).queryByText("Done")).not.toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("gives %s no steps to follow", async (_who, ledger) => {
    await setup(EMPTY, ledger);
    expect(await screen.findByText("Nothing has been recorded yet")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "First steps" })).not.toBeInTheDocument();
  });
});

describe("loading and failing", () => {
  it("announces that it is loading", async () => {
    await setup({ "report.balances": () => new Promise(() => {}) });
    expect(screen.getByRole("status", { name: "Loading balances" })).toBeInTheDocument();
  });

  it("offers a retry", async () => {
    await setup({
      "report.balances": () => {
        throw new Error("Failed to fetch");
      },
    });
    expect(await screen.findByText(/server could not be reached/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
