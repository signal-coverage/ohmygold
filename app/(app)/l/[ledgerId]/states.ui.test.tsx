import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, SYSTEM_ACCOUNTS } from "@/lib/testing/accounts";
import { entry } from "@/lib/testing/journal";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { NOW, balance, netWorth, partialNetWorth } from "@/lib/testing/reports";
import { AccountsScreen } from "./accounts/components/AccountsScreen";
import { AssertionsScreen } from "./assertions/components/AssertionsScreen";
import { AuditScreen } from "./audit/components/AuditScreen";
import { DashboardScreen } from "./components/DashboardScreen";
import { ImportExportScreen } from "./import-export/components/ImportExportScreen";
import { JournalScreen } from "./journal/components/JournalScreen";
import { NewOperationScreen } from "./operations/new/components/NewOperationScreen";
import { RatesScreen } from "./rates/components/RatesScreen";
import { BridgeScreen } from "./reports/bridge/components/BridgeScreen";
import { CashFlowScreen } from "./reports/cash-flow/components/CashFlowScreen";
import { IncomeExpenseScreen } from "./reports/income-expense/components/IncomeExpenseScreen";
import { NetWorthScreen } from "./reports/net-worth/components/NetWorthScreen";
import { StatementScreen } from "./reports/statement/components/StatementScreen";
import { SettingsScreen } from "./settings/components/SettingsScreen";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/page"));

let fetched: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  // The statement needs an account and the rates page opens its form from a link: both read the same query.
  // The import and export page downloads and uploads files outside tRPC. An empty answer is a download.
  fetched = vi.fn(async () => new Response(new Blob()));
  vi.stubGlobal("fetch", fetched);
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  nav.reset(`account=${BANK_ARS.id}&base=USD&quote=ARS`);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BASIS = { rateSource: "manual", maxAgeMs: 0 };
const MONTH = { month: "2026-12", income: "0.00", expense: "0.00", net: "0.00", inflow: "0.00", outflow: "0.00" };
const DATA: ApiHandlers = {
  "account.list": () => ACCOUNTS,
  "operation.journal": () => ({ items: [entry(1)] }),
  "rate.list": () => [
    { id: "r", base: "USD", quote: "ARS", rate: "1250", effectiveAt: NOW, source: "manual", sourceType: "MANUAL", createdAt: NOW },
  ],
  "audit.integrityCheck": () => ({ findings: [], checkedEntries: 1 }),
  "workbook.imports.list": () => [],
  "report.balances": () => ({ asOf: NOW, lines: [balance(BANK_ARS, "1000"), balance(BANK_USD, "10")] }),
  "report.netWorth": () => partialNetWorth(),
  "report.incomeExpense": () => ({
    displayCurrency: "ARS",
    basis: { ...BASIS, valuation: "rate at each entry date" },
    months: [MONTH],
    categories: [],
    realizedFx: { byMonth: {}, total: "0.00" },
    totals: MONTH,
    complete: true,
    unvalued: [],
  }),
  "report.cashFlow": () => ({ currency: "ARS", months: [MONTH], total: MONTH }),
  "report.statement": () => ({ accountId: BANK_ARS.id, currency: "ARS", opening: { native: "0", functional: "0" }, lines: [], closing: { native: "0", functional: "0" } }),
  "report.bridge": () => ({
    from: "2026-01-01",
    to: "2026-12-23",
    currency: "ARS",
    closingAt: NOW,
    opening: "0.00",
    closing: "0.00",
    lines: { income: "0.00", expenses: "0.00", realizedFx: "0.00", equityAndOpening: "0.00", unrealizedFxChange: "0.00" },
    reconciles: true,
    complete: true,
    unvalued: [],
  }),
};

const LOADED: [string, ReactNode][] = [
  ["Dashboard", <DashboardScreen key="" />],
  ["Accounts", <AccountsScreen key="" />],
  ["New operation", <NewOperationScreen key="" />],
  ["Journal", <JournalScreen key="" />],
  ["Exchange rates", <RatesScreen key="" />],
  ["Balance assertions", <AssertionsScreen key="" />],
  ["Net worth", <NetWorthScreen key="" />],
  ["Income and expense", <IncomeExpenseScreen key="" />],
  ["Cash flow", <CashFlowScreen key="" />],
  ["Statement", <StatementScreen key="" />],
  ["Net worth bridge", <BridgeScreen key="" />],
  ["Import and export", <ImportExportScreen key="" />],
];
/** These read nothing until they are asked to. */
const STILL: [string, ReactNode][] = [
  ["Settings", <SettingsScreen key="" />],
  ["Audit", <AuditScreen key="" />],
];
const PAGES = [...LOADED, ...STILL];

const answering = (answer: () => unknown): ApiHandlers => Object.fromEntries(Object.keys(DATA).map((path) => [path, answer]));
const settled = () => waitFor(() => expect(screen.queryByRole("status", { name: /^Loading/ })).not.toBeInTheDocument());
const title = () => screen.getByRole("heading", { level: 1, hidden: true });

describe("every page of a ledger", () => {
  it.each(LOADED)("%s: has its title and says what is loading while it loads", async (name, page) => {
    await renderInLedger(page, answering(() => new Promise(() => {})));
    expect(title()).toHaveTextContent(name);
    expect(screen.getAllByRole("status", { name: /^Loading/ }).length).toBeGreaterThan(0);
  });

  it.each(LOADED)("%s: keeps its title, says what failed and offers to try again", async (name, page) => {
    await renderInLedger(
      page,
      answering(() => {
        throw new Error("Failed to fetch");
      }),
    );
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("could not be loaded");
    expect(title()).toHaveTextContent(name);
    expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThan(0);
  });

  it.each(PAGES)("%s: names every control and skips no heading level", async (name, page) => {
    await renderInLedger(page, DATA);
    await settled();
    expect(title()).toHaveTextContent(name);
    for (const role of ["button", "textbox", "checkbox", "table", "form", "link"]) {
      for (const element of screen.queryAllByRole(role)) expect(element, element.outerHTML.slice(0, 200)).toHaveAccessibleName();
    }
    for (const input of document.querySelectorAll('input:not([type="hidden"])')) {
      if (input.closest('[aria-hidden="true"]') === null) expect(input, input.outerHTML).toHaveAccessibleName();
    }
    const levels = [...document.querySelectorAll("h1, h2, h3, h4")].filter((h) => h.closest('[role="dialog"]') === null).map((h) => Number(h.tagName[1]));
    levels.forEach((level, index) => expect(level, `headings ${levels.join()}`).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1));
  });
});

describe.each([
  ["a viewer", { role: "VIEWER" as const }],
  ["an archived ledger", { ledger: { status: "ARCHIVED" as const, lockedThrough: "2026-01-31" } }],
])("%s", (_who, ledger) => {
  const READS = new Set([...Object.keys(DATA), "ledger.overview", "settings.setDisplayCurrency"]);

  it.each(PAGES)("reads %s and writes nothing by pressing or submitting anything in it", async (_name, page) => {
    const { calls } = await renderInLedger(page, { ...DATA, "report.netWorth": () => partialNetWorth() }, ledger);
    await settled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    for (const form of screen.queryAllByRole("form")) fireEvent.submit(form);
    for (const button of screen.queryAllByRole("button")) {
      // A select only opens a list.
      if (button.getAttribute("aria-haspopup") === null && document.contains(button)) await userEvent.click(button);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.map((call) => call.path).filter((path) => !READS.has(path))).toEqual([]);
    expect(fetched.mock.calls.filter(([, init]) => init?.method !== undefined)).toEqual([]);
  });
});

describe("a ledger with nothing in it", () => {
  const EMPTY: ApiHandlers = {
    ...DATA,
    "account.list": () => SYSTEM_ACCOUNTS,
    "operation.journal": () => ({ items: [] }),
    "rate.list": () => [],
    "report.balances": () => ({ asOf: NOW, lines: [] }),
    "report.netWorth": () => netWorth({ lines: [], total: "0.00" }),
  };

  it.each([
    ["Dashboard", <DashboardScreen key="" />, "Nothing has been recorded yet. This is the way to start."],
    ["Accounts", <AccountsScreen key="" />, "You have no accounts yet"],
    ["New operation", <NewOperationScreen key="" />, "There is no account to record in yet"],
    ["Journal", <JournalScreen key="" />, "Nothing has been recorded yet."],
    ["Balance assertions", <AssertionsScreen key="" />, "There is no account to declare a balance for yet"],
    ["Net worth", <NetWorthScreen key="" />, "No account had a balance then."],
    ["Income and expense", <IncomeExpenseScreen key="" />, "Nothing was earned or spent in this period"],
    ["Statement", <StatementScreen key="" />, "Choose an account to see its statement"],
  ])("%s: says so", async (_name, page, text) => {
    await renderInLedger(page, EMPTY);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
