import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, SYSTEM_ACCOUNTS } from "@/lib/testing/accounts";
import { entry } from "@/lib/testing/journal";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { NOW, netWorth, partialNetWorth } from "@/lib/testing/reports";
import { CATEGORIES, movement, overview } from "@/lib/testing/wallet";
import { AccountsScreen } from "./accounts/components/AccountsScreen";
import { AssertionsScreen } from "./assertions/components/AssertionsScreen";
import { AuditScreen } from "./audit/components/AuditScreen";
import { CategoriesScreen } from "./categories/components/CategoriesScreen";
import { HomeScreen } from "./components/HomeScreen";
import { ImportExportScreen } from "./import-export/components/ImportExportScreen";
import { JournalScreen } from "./journal/components/JournalScreen";
import { NewOperationScreen } from "./operations/new/components/NewOperationScreen";
import { PreferencesScreen } from "./preferences/components/PreferencesScreen";
import { RatesScreen } from "./rates/components/RatesScreen";
import { BridgeScreen } from "./reports/bridge/components/BridgeScreen";
import { CashFlowScreen } from "./reports/cash-flow/components/CashFlowScreen";
import { IncomeExpenseScreen } from "./reports/income-expense/components/IncomeExpenseScreen";
import { ReportsScreen } from "./reports/components/ReportsScreen";
import { NetWorthScreen } from "./reports/net-worth/components/NetWorthScreen";
import { StatementScreen } from "./reports/statement/components/StatementScreen";
import { SettingsScreen } from "./settings/components/SettingsScreen";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/page"));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: "user_1" }) }));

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
  "category.list": () => CATEGORIES,
  "wallet.overview": () => overview(),
  "wallet.movements": () => ({ items: [movement()], hasMore: false }),
  "operation.journal": () => ({ items: [entry(1)] }),
  "rate.list": () => [
    { id: "r", base: "USD", quote: "ARS", rate: "1250", effectiveAt: NOW, source: "manual", sourceType: "MANUAL", createdAt: NOW },
  ],
  "audit.integrityCheck": () => ({ findings: [], checkedEntries: 1 }),
  "workbook.imports.list": () => [],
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
  ["Inicio", <HomeScreen key="" />],
  ["Cuentas", <AccountsScreen key="" />],
  ["Categorías", <CategoriesScreen key="" />],
  ["Nueva operación", <NewOperationScreen key="" />],
  ["Movimientos", <JournalScreen key="" />],
  ["Tipos de cambio", <RatesScreen key="" />],
  ["Saldos declarados", <AssertionsScreen key="" />],
  ["Patrimonio neto", <NetWorthScreen key="" />],
  ["Ingresos y gastos", <IncomeExpenseScreen key="" />],
  ["Flujo de fondos", <CashFlowScreen key="" />],
  ["Extracto", <StatementScreen key="" />],
  ["Variación del patrimonio", <BridgeScreen key="" />],
  ["Importar y exportar", <ImportExportScreen key="" />],
];
/** These read nothing until they are asked to. */
const STILL: [string, ReactNode][] = [
  ["Configuración", <SettingsScreen key="" />],
  ["Auditoría", <AuditScreen key="" />],
  ["Reportes", <ReportsScreen key="" />],
  ["Ajustes", <PreferencesScreen key="" />],
];
const PAGES = [...LOADED, ...STILL];

const answering = (answer: () => unknown): ApiHandlers => Object.fromEntries(Object.keys(DATA).map((path) => [path, answer]));
const settled = () => waitFor(() => expect(screen.queryByRole("status", { name: /^Cargando/ })).not.toBeInTheDocument());
const title = () => screen.getByRole("heading", { level: 1, hidden: true });

describe("every page of a ledger", () => {
  it.each(LOADED)("%s: has its title and says what is loading while it loads", async (name, page) => {
    await renderInLedger(page, answering(() => new Promise(() => {})));
    expect(title()).toHaveTextContent(name);
    expect(screen.getAllByRole("status", { name: /^Cargando/ }).length).toBeGreaterThan(0);
  });

  it.each(LOADED)("%s: keeps its title, says what failed and offers to try again", async (name, page) => {
    await renderInLedger(
      page,
      answering(() => {
        throw new Error("Failed to fetch");
      }),
    );
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("No se pud");
    expect(title()).toHaveTextContent(name);
    expect(screen.getAllByRole("button", { name: "Reintentar" }).length).toBeGreaterThan(0);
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
    "wallet.overview": () => overview({ accounts: [] }),
    "wallet.movements": () => ({ items: [], hasMore: false }),
    "operation.journal": () => ({ items: [] }),
    "rate.list": () => [],
    "report.netWorth": () => netWorth({ lines: [], total: "0.00" }),
  };

  it.each([
    ["Inicio", <HomeScreen key="" />, "Todavía no se registró nada. Así se empieza."],
    ["Cuentas", <AccountsScreen key="" />, "Todavía no tiene cuentas"],
    ["Nueva operación", <NewOperationScreen key="" />, "Todavía no hay una cuenta en la que registrar"],
    ["Movimientos", <JournalScreen key="" />, "Todavía no se registró nada."],
    ["Saldos declarados", <AssertionsScreen key="" />, "Todavía no hay una cuenta para la cual declarar un saldo"],
    ["Patrimonio neto", <NetWorthScreen key="" />, "Ninguna cuenta tenía saldo entonces."],
    ["Ingresos y gastos", <IncomeExpenseScreen key="" />, "No hubo ingresos ni gastos en este período"],
    ["Extracto", <StatementScreen key="" />, "Elija una cuenta para ver su extracto"],
  ])("%s: says so", async (_name, page, text) => {
    await renderInLedger(page, EMPTY);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
