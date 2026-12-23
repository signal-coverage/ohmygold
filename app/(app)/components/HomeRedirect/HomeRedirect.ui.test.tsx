import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A, LEDGER_B, summary } from "@/lib/testing/ledgers";
import { apiError, renderWithApi } from "@/lib/testing/renderWithApi";
import { HomeRedirect } from ".";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
beforeEach(() => nav.replace.mockClear());

describe("HomeRedirect", () => {
  it("sends someone without ledgers to create one", async () => {
    renderWithApi(<HomeRedirect />, { "ledger.list": () => [] });
    expect(screen.getByRole("status", { name: "Opening your ledger" })).toBeInTheDocument();
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith("/ledgers/new"));
  });

  it("opens the first ledger by name, whatever order they arrive in", async () => {
    renderWithApi(<HomeRedirect />, { "ledger.list": () => [summary({ name: "Work" }), summary({ id: LEDGER_B, name: "home" })] });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_B}`));
  });

  it("prefers a ledger in use to an archived one", async () => {
    renderWithApi(<HomeRedirect />, { "ledger.list": () => [summary({ id: LEDGER_B, name: "Aaa", status: "ARCHIVED" }), summary({ name: "Work" })] });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledExactlyOnceWith(`/l/${LEDGER_A}`));
  });

  it("explains a failure and goes nowhere", async () => {
    renderWithApi(<HomeRedirect />, {
      "ledger.list": () => {
        throw apiError("Something went wrong.", { code: "INTERNAL_SERVER_ERROR" });
      },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Your ledgers could not be loaded");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });
});
