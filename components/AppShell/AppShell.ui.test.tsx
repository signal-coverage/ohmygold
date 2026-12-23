import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { LEDGER_A, summary } from "@/lib/testing/ledgers";
import { renderWithApi } from "@/lib/testing/renderWithApi";

const nav = vi.hoisted(() => ({ pathname: "/", ledgerId: undefined as string | undefined }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => nav.pathname,
  useParams: () => (nav.ledgerId === undefined ? {} : { ledgerId: nav.ledgerId }),
}));
vi.mock("@clerk/nextjs", () => ({ UserButton: () => <button type="button">Account menu</button> }));

const HANDLERS = { "ledger.list": () => [summary()] };

function renderAt(pathname: string, ledgerId?: string) {
  nav.pathname = pathname;
  nav.ledgerId = ledgerId;
  return renderWithApi(
    <AppShell>
      <h1>Content</h1>
    </AppShell>,
    HANDLERS,
  );
}

beforeEach(() => {
  nav.ledgerId = undefined;
});

describe("AppShell", () => {
  it("links every section of the current ledger", () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    const links = within(screen.getByRole("navigation", { name: "Libro" })).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Panel", `/l/${LEDGER_A}`],
      ["Cuentas", `/l/${LEDGER_A}/accounts`],
      ["Nueva operación", `/l/${LEDGER_A}/operations/new`],
      ["Diario", `/l/${LEDGER_A}/journal`],
      ["Tipos de cambio", `/l/${LEDGER_A}/rates`],
      ["Saldos declarados", `/l/${LEDGER_A}/assertions`],
      ["Patrimonio neto", `/l/${LEDGER_A}/reports/net-worth`],
      ["Ingresos y gastos", `/l/${LEDGER_A}/reports/income-expense`],
      ["Flujo de fondos", `/l/${LEDGER_A}/reports/cash-flow`],
      ["Extracto", `/l/${LEDGER_A}/reports/statement`],
      ["Variación del patrimonio", `/l/${LEDGER_A}/reports/bridge`],
      ["Importar y exportar", `/l/${LEDGER_A}/import-export`],
      ["Configuración", `/l/${LEDGER_A}/settings`],
      ["Auditoría", `/l/${LEDGER_A}/audit`],
    ]);
    expect(within(screen.getByRole("list", { name: "Informes" })).getAllByRole("link")).toHaveLength(5);
  });

  it("marks only the current route", () => {
    renderAt(`/l/${LEDGER_A}/reports/bridge`, LEDGER_A);
    const current = screen.getAllByRole("link").filter((l) => l.hasAttribute("aria-current"));
    expect(current.map((l) => l.textContent)).toEqual(["Variación del patrimonio"]);
    expect(current[0]).toHaveAttribute("aria-current", "page");
  });

  it("renders the ledger switcher, the account menu and the page inside main", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    expect(await screen.findByRole("button", { name: /Personal/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Account menu" })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("heading", { name: "Content" })).toBeInTheDocument();
  });

  it("has no ledger navigation outside a ledger", () => {
    renderAt("/ledgers/new");
    expect(screen.queryByRole("navigation", { name: "Libro" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Navegación" })).not.toBeInTheDocument();
  });

  it("collapses on small screens behind a button that says whether it is open, and closes on navigation", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    const toggle = screen.getByRole("button", { name: "Navegación" });
    const navigation = screen.getByRole("navigation", { name: "Libro" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", navigation.id);
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    navigation.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(within(navigation).getByRole("link", { name: "Diario" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("lets keyboard users skip the navigation", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Saltar al contenido" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", `#${screen.getByRole("main").id}`);
  });
});
