import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A, LEDGER_B, summary } from "@/lib/testing/ledgers";
import { apiError, renderWithApi, type ApiCall } from "@/lib/testing/renderWithApi";
import { HomeRedirect } from ".";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
beforeEach(() => nav.replace.mockClear());

const paths = (calls: ApiCall[], path: string) => calls.filter((call) => call.path === path);
const created = () => ({ ledgerId: LEDGER_A, created: true });
const failed = () => {
  throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
};

describe("HomeRedirect", () => {
  it("prepares a wallet for someone without ledgers and opens it", async () => {
    const { calls } = renderWithApi(<HomeRedirect />, { "ledger.list": () => [], "wallet.createStarter": created });
    expect(screen.getByRole("status", { name: "Abriendo su libro" })).toBeInTheDocument();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_A}`));
    expect(paths(calls, "wallet.createStarter")).toHaveLength(1);
  });

  it("reads the ledgers again once the wallet exists, and still opens it only once", async () => {
    let isCreated = false;
    const { calls, queryClient } = renderWithApi(<HomeRedirect />, {
      "ledger.list": () => (isCreated ? [summary()] : []),
      "wallet.createStarter": () => ((isCreated = true), created()),
    });
    await waitFor(() => expect(paths(calls, "ledger.list")).toHaveLength(2));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_A}`);
  });

  it("asks for the wallet once, even when effects run twice", async () => {
    const { calls } = renderWithApi(
      <StrictMode>
        <HomeRedirect />
      </StrictMode>,
      { "ledger.list": () => [], "wallet.createStarter": created },
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/l/${LEDGER_A}`));
    expect(paths(calls, "wallet.createStarter")).toHaveLength(1);
  });

  it("explains that the wallet could not be prepared and offers the way out", async () => {
    let attempts = 0;
    renderWithApi(<HomeRedirect />, { "ledger.list": () => [], "wallet.createStarter": () => (++attempts === 1 ? failed() : created()) });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No se pudo preparar su billetera");
    expect(within(alert).getByRole("link", { name: "Crear un libro" })).toHaveAttribute("href", "/ledgers/new");
    expect(nav.replace).not.toHaveBeenCalled();

    await userEvent.click(within(alert).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_A}`));
  });

  it("opens the first ledger by name, whatever order they arrive in", async () => {
    const { calls } = renderWithApi(<HomeRedirect />, { "ledger.list": () => [summary({ name: "Work" }), summary({ id: LEDGER_B, name: "home" })] });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_B}`));
    expect(paths(calls, "wallet.createStarter")).toHaveLength(0);
  });

  it("prefers a ledger in use to an archived one", async () => {
    renderWithApi(<HomeRedirect />, { "ledger.list": () => [summary({ id: LEDGER_B, name: "Aaa", status: "ARCHIVED" }), summary({ name: "Work" })] });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_A}`));
  });

  it("explains a failure and goes nowhere", async () => {
    renderWithApi(<HomeRedirect />, { "ledger.list": failed });
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar sus libros");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
