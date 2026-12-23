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
    const links = within(screen.getByRole("navigation", { name: "Ledger" })).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Dashboard", `/l/${LEDGER_A}`],
      ["Accounts", `/l/${LEDGER_A}/accounts`],
      ["New operation", `/l/${LEDGER_A}/operations/new`],
      ["Journal", `/l/${LEDGER_A}/journal`],
      ["Rates", `/l/${LEDGER_A}/rates`],
      ["Assertions", `/l/${LEDGER_A}/assertions`],
      ["Net worth", `/l/${LEDGER_A}/reports/net-worth`],
      ["Income and expense", `/l/${LEDGER_A}/reports/income-expense`],
      ["Cash flow", `/l/${LEDGER_A}/reports/cash-flow`],
      ["Statement", `/l/${LEDGER_A}/reports/statement`],
      ["Net worth bridge", `/l/${LEDGER_A}/reports/bridge`],
      ["Import and export", `/l/${LEDGER_A}/import-export`],
      ["Settings", `/l/${LEDGER_A}/settings`],
      ["Audit", `/l/${LEDGER_A}/audit`],
    ]);
    expect(within(screen.getByRole("list", { name: "Reports" })).getAllByRole("link")).toHaveLength(5);
  });

  it("marks only the current route", () => {
    renderAt(`/l/${LEDGER_A}/reports/bridge`, LEDGER_A);
    const current = screen.getAllByRole("link").filter((l) => l.hasAttribute("aria-current"));
    expect(current.map((l) => l.textContent)).toEqual(["Net worth bridge"]);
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
    expect(screen.queryByRole("navigation", { name: "Ledger" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Navigation" })).not.toBeInTheDocument();
  });

  it("collapses on small screens behind a button that says whether it is open, and closes on navigation", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    const toggle = screen.getByRole("button", { name: "Navigation" });
    const navigation = screen.getByRole("navigation", { name: "Ledger" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", navigation.id);
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    navigation.addEventListener("click", (e) => e.preventDefault());
    await userEvent.click(within(navigation).getByRole("link", { name: "Journal" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("lets keyboard users skip the navigation", async () => {
    renderAt(`/l/${LEDGER_A}`, LEDGER_A);
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", `#${screen.getByRole("main").id}`);
  });
});
