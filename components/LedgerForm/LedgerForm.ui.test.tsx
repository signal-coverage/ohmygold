import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LedgerForm } from "@/components/LedgerForm";
import { apiError, renderWithApi, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf, selectTrigger } from "@/lib/testing/user";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
beforeEach(() => nav.push.mockClear());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CURRENCIES = [
  { code: "ARS", name: "Argentine Peso", kind: "FIAT", scale: 2 },
  { code: "USD", name: "US Dollar", kind: "FIAT", scale: 2 },
];

async function setup(create: ApiHandlers[string] = ({ ledgerId }: { ledgerId: string }) => ({ ledgerId, created: true })) {
  vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(["America/Argentina/Buenos_Aires", "Europe/Madrid"]);
  const view = renderWithApi(<LedgerForm />, { "ledger.systemCurrencies": () => CURRENCIES, "ledger.create": create, "ledger.list": () => [] });
  await screen.findByLabelText("Name");
  return { ...view, creations: () => view.calls.filter((call) => call.path === "ledger.create").map((call) => call.input as Record<string, string>) };
}
const submit = () => userEvent.click(screen.getByRole("button", { name: "Create ledger" }));

describe("LedgerForm", () => {
  it("creates a ledger under an id made here and opens it", async () => {
    const { creations } = await setup();
    await userEvent.type(screen.getByLabelText("Name"), " Personal ");
    await choose("Functional currency", "ARS, Argentine Peso");
    await choose("Timezone", "Europe/Madrid");
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    const [created] = creations();
    expect(created).toEqual({ ledgerId: expect.stringMatching(UUID), name: "Personal", functionalCurrency: "ARS", timezone: "Europe/Madrid" });
    expect(nav.push).toHaveBeenCalledWith(`/l/${created!.ledgerId}`);
  });

  it("is empty again after success, because the page stays mounted behind the next one", async () => {
    await setup();
    await userEvent.type(screen.getByLabelText("Name"), "Personal");
    await choose("Functional currency", "ARS, Argentine Peso");
    await choose("Timezone", "Europe/Madrid");
    await submit();
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveValue(""));
  });

  it("asks for what is missing and sends nothing", async () => {
    const { creations } = await setup();
    await submit();
    expect(await screen.findByText("Enter a name.")).toBeInTheDocument();
    expect(screen.getByText("Choose a currency.")).toBeInTheDocument();
    expect(creations()).toEqual([]);
  });

  it("warns that the functional currency is permanent", async () => {
    await setup();
    expect(selectTrigger("Functional currency")).toHaveAccessibleDescription(/cannot be changed later/);
  });

  it("offers the browser's timezones, its own first chosen even when the list lacks it", async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "UTC" } as Intl.ResolvedDateTimeFormatOptions);
    await setup();
    expect(selectTrigger("Timezone")).toHaveTextContent("UTC");
    expect(await optionsOf("Timezone")).toEqual(["America/Argentina/Buenos_Aires", "Europe/Madrid", "UTC"]);
    vi.restoreAllMocks();
  });

  it("keeps what was typed and the same id when the server refuses, so a retry cannot create two", async () => {
    let attempts = 0;
    const { creations } = await setup(({ ledgerId }: { ledgerId: string }) => {
      attempts += 1;
      if (attempts === 1) throw apiError("The ledger was busy. Try again.", { code: "CONFLICT", appCode: "CONCURRENCY" });
      return { ledgerId, created: true };
    });
    await userEvent.type(screen.getByLabelText("Name"), "Personal");
    await choose("Functional currency", "USD, US Dollar");
    await choose("Timezone", "Europe/Madrid");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("The ledger was busy. Try again.");
    expect(nav.push).not.toHaveBeenCalled();
    await submit();
    await waitFor(() => expect(nav.push).toHaveBeenCalledTimes(1));
    expect(creations()[1]).toEqual(creations()[0]);
  });
});
