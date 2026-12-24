import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LedgerBoundary } from "@/components/LedgerBoundary";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { LEDGER_A, LEDGER_B, overview } from "@/lib/testing/ledgers";
import { apiError, renderWithApi } from "@/lib/testing/renderWithApi";

function Probe() {
  const { ledgerId, ledger, role, canWrite } = useCurrentLedger();
  return <p>{`${ledgerId} ${ledger.name} ${role} ${canWrite ? "writable" : "read-only"}`}</p>;
}

describe("LedgerBoundary", () => {
  it("announces loading, then gives its children the current ledger", async () => {
    renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      { "ledger.overview": () => overview() },
    );
    expect(screen.getByRole("status", { name: "Cargando el libro" })).toBeInTheDocument();
    expect(await screen.findByText(`${LEDGER_A} Personal OWNER writable`)).toBeInTheDocument();
  });

  it("passes on to its pages the height left to it", async () => {
    renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      { "ledger.overview": () => overview() },
    );
    expect((await screen.findByText(/writable$/)).parentElement).toHaveClass("flex", "flex-col", "flex-1");
  });

  it("says an archived ledger is read-only", async () => {
    renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      { "ledger.overview": () => overview({ ledger: { status: "ARCHIVED" } }) },
    );
    expect(await screen.findByText(/read-only$/)).toBeInTheDocument();
    expect(screen.getByText("Este libro está archivado")).toBeInTheDocument();
  });

  it.each(["FORBIDDEN", "NOT_FOUND", "BAD_REQUEST"])("explains a ledger that cannot be opened (%s) without offering a retry", async (code) => {
    renderWithApi(
      <LedgerBoundary ledgerId="nope">
        <Probe />
      </LedgerBoundary>,
      {
        "ledger.overview": () => {
          throw apiError("raw server text", { code });
        },
      },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("no existe o usted no es miembro");
    expect(screen.queryByText("raw server text")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar" })).not.toBeInTheDocument();
  });

  it.each(["FORBIDDEN", "NOT_FOUND", "UNAUTHORIZED"])("closes an open ledger when a refresh answers %s", async (code) => {
    let isRevoked = false;
    const { queryClient } = renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      {
        "ledger.overview": () => {
          if (isRevoked) throw apiError("raw server text", { code });
          return overview();
        },
      },
    );
    await screen.findByText(/writable$/);
    isRevoked = true;
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo abrir el libro");
    expect(screen.queryByText(/Personal/)).not.toBeInTheDocument();
  });

  it("offers a retry for any other failure", async () => {
    let attempts = 0;
    renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      {
        "ledger.overview": () => {
          attempts += 1;
          if (attempts === 1) throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
          return overview();
        },
      },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Algo salió mal.");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/writable$/)).toBeInTheDocument();
  });

  it("never shows the previous ledger while the next one loads", async () => {
    const { rerender } = renderWithApi(
      <LedgerBoundary ledgerId={LEDGER_A}>
        <Probe />
      </LedgerBoundary>,
      { "ledger.overview": ({ ledgerId }: { ledgerId: string }) => (ledgerId === LEDGER_A ? overview() : new Promise(() => {})) },
    );
    await screen.findByText(/Personal/);
    rerender(
      <LedgerBoundary ledgerId={LEDGER_B}>
        <Probe />
      </LedgerBoundary>,
    );
    expect(screen.queryByText(/Personal/)).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Cargando el libro" })).toBeInTheDocument();
  });

  it("starts its pages afresh for another ledger, so a draft never crosses over", async () => {
    const handlers = { "ledger.overview": ({ ledgerId }: { ledgerId: string }) => overview({ ledger: { id: ledgerId } }) };
    const boundary = (ledgerId: string) => (
      <LedgerBoundary ledgerId={ledgerId}>
        <input aria-label="Draft" />
      </LedgerBoundary>
    );
    const { rerender, queryClient } = renderWithApi(boundary(LEDGER_A), handlers);
    await userEvent.type(await screen.findByLabelText("Draft"), "100");
    // Already in the cache, so the switch shows no loading state that would unmount the page by itself.
    const [cached] = queryClient.getQueryCache().getAll();
    const [path, options] = cached!.queryKey as [string[], object];
    queryClient.setQueryData([path, { ...options, input: { ledgerId: LEDGER_B } }], overview({ ledger: { id: LEDGER_B } }));
    rerender(boundary(LEDGER_B));
    expect(screen.getByLabelText("Draft")).toHaveValue("");
  });

  it("refuses useCurrentLedger outside of it", () => {
    expect(() => render(<Probe />)).toThrow("useCurrentLedger needs a LedgerBoundary");
  });
});
