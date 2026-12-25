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

const sections = () => within(screen.getByRole("navigation", { name: "Libro" })).getAllByRole("link");

beforeEach(() => {
  nav.ledgerId = undefined;
});

describe("AppShell", () => {
  it("links the four sections of the current ledger, each an icon that says its name", () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    const expected = [
      ["Inicio", `/l/${LEDGER_A}`],
      ["Movimientos", `/l/${LEDGER_A}/journal`],
      ["Reportes", `/l/${LEDGER_A}/reports`],
      ["Ajustes", `/l/${LEDGER_A}/preferences`],
    ];
    const links = sections();
    expect(links.map((link) => [link.getAttribute("title"), link.getAttribute("href")])).toEqual(expected);
    links.forEach((link, index) => expect(link).toHaveAccessibleName(expected[index]![0]));
  });

  it.each([
    ["", "Inicio"],
    ["/journal", "Movimientos"],
    ["/operations/new", "Movimientos"],
    ["/reports", "Reportes"],
    ["/reports/net-worth", "Reportes"],
    ["/preferences", "Ajustes"],
    ["/accounts", "Ajustes"],
    ["/categories", "Ajustes"],
    ["/assertions", "Ajustes"],
    ["/audit", "Ajustes"],
    ["/import-export", "Ajustes"],
    ["/settings", "Ajustes"],
  ])('marks only the section that holds "%s": %s', (path, section) => {
    renderAt(`/l/${LEDGER_A}${path}`, LEDGER_A);
    const current = sections().filter((link) => link.hasAttribute("aria-current"));
    expect(current.map((link) => link.getAttribute("title"))).toEqual([section]);
    expect(current[0]).toHaveAttribute("aria-current", "page");
  });

  it("has no section for exchange rates, which the app no longer keeps", () => {
    renderAt(`/l/${LEDGER_A}/rates`, LEDGER_A);
    expect(sections().filter((link) => link.hasAttribute("aria-current"))).toEqual([]);
  });

  it("renders the ledger switcher, the account menu and the page inside main", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    expect(await screen.findByRole("button", { name: /Personal/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Account menu" })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("heading", { name: "Content" })).toBeInTheDocument();
  });

  it("has no ledger navigation outside a ledger", () => {
    renderAt("/ledgers/new");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("shows the sections as they are, with no button to open them", () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    expect(screen.queryByRole("button", { name: "Navegación" })).not.toBeInTheDocument();
  });

  it("lets a page take the height left under the top bar", () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    expect(screen.getByRole("main")).toHaveClass("flex", "flex-col", "flex-1");
  });

  it("lets keyboard users skip the navigation", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Saltar al contenido" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", `#${screen.getByRole("main").id}`);
  });
});
