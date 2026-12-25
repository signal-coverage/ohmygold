import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LedgerBoundary } from "@/components/LedgerBoundary";
import { LedgerSwitcher } from "@/components/LedgerSwitcher";
import { trpc } from "@/lib/trpc/client";
import { LEDGER_A, LEDGER_B, summary } from "@/lib/testing/ledgers";
import { apiError, renderWithApi } from "@/lib/testing/renderWithApi";

const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: "/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => nav.pathname,
  useParams: () => ({ ledgerId: nav.pathname.split("/")[2] }),
}));

const LEDGERS = [summary(), summary({ id: LEDGER_B, name: "Business", status: "ARCHIVED" })];

beforeEach(() => {
  nav.push.mockClear();
  nav.pathname = `/l/${LEDGER_A}/journal`;
});

describe("LedgerSwitcher", () => {
  it("shows the current ledger and lists every ledger, naming the archived ones", async () => {
    renderWithApi(<LedgerSwitcher />, { "ledger.list": () => LEDGERS });
    const trigger = await screen.findByRole("button", { name: /Libro/ });
    expect(trigger).toHaveTextContent("Personal");
    await userEvent.click(trigger);
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(["Personal", "Business (archivado)"]);
  });

  it("changes the URL segment, keeps the section and marks ledger-scoped data stale", async () => {
    function Accounts() {
      trpc.account.list.useQuery({ ledgerId: LEDGER_B });
      trpc.ledger.systemCurrencies.useQuery();
      return null;
    }
    const { queryClient } = renderWithApi(
      <>
        <LedgerSwitcher />
        <Accounts />
      </>,
      { "ledger.list": () => LEDGERS, "account.list": () => [], "ledger.systemCurrencies": () => [] },
    );
    const isStale = (path: string) =>
      queryClient
        .getQueryCache()
        .getAll()
        .find((q) => (q.queryKey[0] as string[]).join(".") === path)?.state.isInvalidated;
    await waitFor(() => expect(isStale("account.list")).toBe(false));
    await userEvent.click(await screen.findByRole("button", { name: /Libro/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Business (archivado)" }));
    expect(nav.push).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_B}/journal`);
    expect(isStale("account.list")).toBe(true);
    expect(isStale("ledger.list")).toBe(false);
    expect(isStale("ledger.systemCurrencies")).toBe(false);
  });

  it("does nothing when the current ledger is chosen again", async () => {
    renderWithApi(<LedgerSwitcher />, { "ledger.list": () => LEDGERS });
    await userEvent.click(await screen.findByRole("button", { name: /Libro/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Personal" }));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("still lists every ledger and offers a new one when the current one fails to open", async () => {
    renderWithApi(
      <>
        <LedgerSwitcher />
        <LedgerBoundary ledgerId={LEDGER_A}>
          <p>The pages of the ledger</p>
        </LedgerBoundary>
      </>,
      {
        "ledger.list": () => LEDGERS,
        "ledger.overview": () => {
          throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
        },
      },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo abrir el libro");
    expect(screen.getByRole("link", { name: "Nuevo libro" })).toHaveAttribute("href", "/ledgers/new");
    await userEvent.click(await screen.findByRole("button", { name: /Libro Personal|Personal/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Business (archivado)" }));
    expect(nav.push).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_B}/journal`);
  });

  it("always offers a new ledger, also when the list is empty or fails", async () => {
    const { unmount } = renderWithApi(<LedgerSwitcher />, { "ledger.list": () => [] });
    expect(await screen.findByText("Todavía no hay libros")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Nuevo libro" })).toHaveAttribute("href", "/ledgers/new");
    unmount();
    renderWithApi(<LedgerSwitcher />, {
      "ledger.list": () => {
        throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
      },
    });
    expect(await screen.findByText("No se pudieron cargar los libros")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Nuevo libro" })).toBeInTheDocument();
  });
});
