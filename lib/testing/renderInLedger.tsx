import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect } from "vitest";
import { LedgerBoundary } from "@/components/LedgerBoundary";
import { LEDGER_A, overview } from "./ledgers";
import { renderWithApi, type ApiHandlers } from "./renderWithApi";

/** Renders a page as `/l/[ledgerId]` does, once its ledger is loaded. */
export async function renderInLedger(ui: ReactNode, handlers: ApiHandlers = {}, ledger: Parameters<typeof overview>[0] = {}) {
  const view = renderWithApi(<LedgerBoundary ledgerId={LEDGER_A}>{ui}</LedgerBoundary>, { "ledger.overview": () => overview(ledger), ...handlers });
  await waitFor(() => expect(screen.queryByRole("status", { name: "Cargando el libro" })).not.toBeInTheDocument());
  return { ...view, inputsOf: (path: string) => view.calls.filter((call) => call.path === path).map((call) => call.input as Record<string, unknown>) };
}
