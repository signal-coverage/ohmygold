import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LedgerForm } from "@/components/LedgerForm";
import { apiError, renderWithApi, type ApiHandlers } from "@/lib/testing/renderWithApi";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
beforeEach(() => nav.push.mockClear());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function setup(create: ApiHandlers[string] = ({ ledgerId }: { ledgerId: string }) => ({ ledgerId, created: true })) {
  const view = renderWithApi(<LedgerForm />, { "ledger.create": create, "ledger.list": () => [] });
  return { ...view, creations: () => view.calls.filter((call) => call.path === "ledger.create").map((call) => call.input as Record<string, string>) };
}
const submit = () => userEvent.click(screen.getByRole("button", { name: "Crear libro" }));

describe("LedgerForm", () => {
  it("asks only for a name, and needs nothing from the server to be filled in", () => {
    const { calls } = setup();
    const form = screen.getByRole("form", { name: "Nuevo libro" });
    expect(screen.getByRole("textbox")).toBe(screen.getByLabelText("Nombre"));
    expect([...form.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["Crear libro"]);
    expect(calls).toEqual([]);
  });

  it("creates a ledger under an id made here and opens it", async () => {
    const { creations } = setup();
    await userEvent.type(screen.getByLabelText("Nombre"), " Personal ");
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const [created] = creations();
    expect(created).toEqual({ ledgerId: expect.stringMatching(UUID), name: "Personal" });
    expect(nav.push).toHaveBeenCalledWith(`/l/${created!.ledgerId}`);
  });

  it("is empty again after success, because the page stays mounted behind the next one", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("Nombre"), "Personal");
    await submit();
    await waitFor(() => expect(screen.getByLabelText("Nombre")).toHaveValue(""));
  });

  it("asks for what is missing and sends nothing", async () => {
    const { creations } = setup();
    await submit();
    expect(await screen.findByText("Ingrese un nombre.")).toBeInTheDocument();
    expect(creations()).toEqual([]);
  });

  it("keeps what was typed and the same id when the server refuses, so a retry cannot create two", async () => {
    let attempts = 0;
    const { creations } = setup(({ ledgerId }: { ledgerId: string }) => {
      attempts += 1;
      if (attempts === 1) throw apiError("El libro estaba ocupado. Inténtelo de nuevo.", { code: "CONFLICT", appCode: "CONCURRENCY" });
      return { ledgerId, created: true };
    });
    await userEvent.type(screen.getByLabelText("Nombre"), "Personal");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("El libro estaba ocupado. Inténtelo de nuevo.");
    expect(nav.push).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Personal");
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect(creations()[1]).toEqual(creations()[0]);
  });
});
