import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LedgerForm } from "@/components/LedgerForm";
import { apiError, renderWithApi, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, selectTrigger } from "@/lib/testing/user";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
beforeEach(() => nav.push.mockClear());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CURRENCIES = [
  { code: "ARS", name: "Argentine Peso", kind: "FIAT", scale: 2 },
  { code: "USD", name: "US Dollar", kind: "FIAT", scale: 2 },
];

async function setup(create: ApiHandlers[string] = ({ ledgerId }: { ledgerId: string }) => ({ ledgerId, created: true })) {
  const view = renderWithApi(<LedgerForm />, { "ledger.systemCurrencies": () => CURRENCIES, "ledger.create": create, "ledger.list": () => [] });
  await screen.findByLabelText("Nombre");
  return { ...view, creations: () => view.calls.filter((call) => call.path === "ledger.create").map((call) => call.input as Record<string, string>) };
}
const submit = () => userEvent.click(screen.getByRole("button", { name: "Crear libro" }));

describe("LedgerForm", () => {
  it("creates a ledger under an id made here and opens it", async () => {
    const { creations } = await setup();
    await userEvent.type(screen.getByLabelText("Nombre"), " Personal ");
    await choose("Moneda funcional", "ARS, Peso argentino");
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const [created] = creations();
    expect(created).toEqual({ ledgerId: expect.stringMatching(UUID), name: "Personal", functionalCurrency: "ARS" });
    expect(nav.push).toHaveBeenCalledWith(`/l/${created!.ledgerId}`);
  });

  it("is empty again after success, because the page stays mounted behind the next one", async () => {
    await setup();
    await userEvent.type(screen.getByLabelText("Nombre"), "Personal");
    await choose("Moneda funcional", "ARS, Peso argentino");
    await submit();
    await waitFor(() => expect(screen.getByLabelText("Nombre")).toHaveValue(""));
  });

  it("asks for what is missing and sends nothing", async () => {
    const { creations } = await setup();
    await submit();
    expect(await screen.findByText("Ingrese un nombre.")).toBeInTheDocument();
    expect(screen.getByText("Elija una moneda.")).toBeInTheDocument();
    expect(creations()).toEqual([]);
  });

  it("warns that the functional currency is permanent", async () => {
    await setup();
    expect(selectTrigger("Moneda funcional")).toHaveAccessibleDescription(/No se puede cambiar después/);
  });

  it("keeps what was typed and the same id when the server refuses, so a retry cannot create two", async () => {
    let attempts = 0;
    const { creations } = await setup(({ ledgerId }: { ledgerId: string }) => {
      attempts += 1;
      if (attempts === 1) throw apiError("El libro estaba ocupado. Inténtelo de nuevo.", { code: "CONFLICT", appCode: "CONCURRENCY" });
      return { ledgerId, created: true };
    });
    await userEvent.type(screen.getByLabelText("Nombre"), "Personal");
    await choose("Moneda funcional", "USD, Dólar estadounidense");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("El libro estaba ocupado. Inténtelo de nuevo.");
    expect(nav.push).not.toHaveBeenCalled();
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect(creations()[1]).toEqual(creations()[0]);
  });
});
