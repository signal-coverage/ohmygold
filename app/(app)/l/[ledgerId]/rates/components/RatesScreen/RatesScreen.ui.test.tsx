import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uuid } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf, selectTrigger } from "@/lib/testing/user";
import type { RouterOutputs } from "@/lib/trpc/client";
import { RatesScreen } from ".";

type Rate = RouterOutputs["rate"]["list"][number];

const nav = vi.hoisted(() => ({ replace: vi.fn(), query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.replace.mockClear();
  nav.query = "";
});
afterEach(() => void vi.useRealTimers());

const rate = (n: number, over: Partial<Rate> = {}): Rate => ({
  id: uuid(n),
  base: "USD",
  quote: "ARS",
  rate: "1250.500000000000000000",
  effectiveAt: `2026-12-0${n}T13:00:07.123Z`,
  source: "manual",
  sourceType: "MANUAL",
  createdAt: "2026-12-10T00:00:00.000Z",
  ...over,
});
const OLD = rate(1);
const FIXED = rate(2, { rate: "1300", effectiveAt: OLD.effectiveAt, supersedesId: OLD.id });
const BANK = rate(3, { source: "central-bank", sourceType: "IMPORTED", rate: "1400" });

const setup = (rates: Rate[], handlers: ApiHandlers = {}, ledger = {}) => renderInLedger(<RatesScreen />, { "rate.list": () => rates, "rate.add": () => ({ rateId: "x", replayed: false }), ...handlers }, ledger);
async function openForm(name = "Agregar tipo de cambio") {
  await userEvent.click(await screen.findByRole("button", { name }));
  return within(await screen.findByRole("dialog"));
}
const save = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Guardar tipo de cambio" }));

describe("the rates list", () => {
  it("shows newest first, with source, type and effective time as typed, and marks superseded ones", async () => {
    await setup([OLD, FIXED, BANK]);
    await screen.findByRole("table", { name: "Tipos de cambio" });
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("1 USD = 1.400 ARS");
    expect(rows[0]).toHaveTextContent("central-bank");
    expect(rows[0]).toHaveTextContent("Importado");
    expect(rows[0]).toHaveTextContent("3 dic 2026, 13:00");
    const superseded = rows.filter((row) => within(row).queryByText("Reemplazado") !== null);
    expect(superseded).toHaveLength(1);
    expect(superseded[0]).toHaveTextContent("1.250,5 ARS");
    expect(within(superseded[0]!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("says when there is none", async () => {
    await setup([]);
    expect(await screen.findByText("Todavía no hay tipos de cambio.")).toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("opens no form for %s, not even from a link", async (_who, ledger) => {
    nav.query = "base=USD&quote=ARS";
    await setup([BANK], {}, ledger);
    for (const button of await screen.findAllByRole("button", { name: /^(Agregar tipo de cambio|Corregir)/ })) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("adding a rate", () => {
  it("sends the text typed and an id of the client's, the same one when retried", async () => {
    let attempts = 0;
    const { inputsOf } = await setup([], {
      "rate.add": () => {
        if (++attempts === 1) throw new Error("Failed to fetch");
        return { rateId: "x", replayed: false };
      },
    });
    const dialog = await openForm();
    await choose("Moneda", "USD");
    await userEvent.type(dialog.getByLabelText("Cotización"), "1250,123456789012345678");
    await save(dialog);
    expect(await dialog.findByRole("alert")).toBeInTheDocument();
    await save(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [first, second] = inputsOf("rate.add");
    expect(second).toEqual(first);
    expect(first).toEqual({
      ledgerId: LEDGER_A,
      rateId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      base: "USD",
      quote: "ARS",
      rate: "1250.123456789012345678",
      effectiveAt: "2026-12-23T12:00:00Z",
      source: "manual",
      sourceType: "MANUAL",
    });
    await waitFor(() => expect(inputsOf("rate.list").length).toBeGreaterThan(1));
  });

  it("checks the pair and the rate before sending", async () => {
    const { inputsOf } = await setup([]);
    const dialog = await openForm();
    await userEvent.type(dialog.getByLabelText("Cotización"), "0");
    await save(dialog);
    expect(await dialog.findByText("Elija una moneda.")).toBeInTheDocument();
    expect(dialog.getByText(/Ingrese un tipo de cambio mayor que cero/)).toBeInTheDocument();
    await choose("Moneda", "ARS");
    await save(dialog);
    expect(await dialog.findByText("Elija dos monedas distintas.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
  });

  it("points to the rate already there for that moment", async () => {
    const there = rate(1, { effectiveAt: "2026-12-23T12:00:00.000Z" });
    const { inputsOf } = await setup([there]);
    const dialog = await openForm();
    await choose("Moneda", "USD");
    await userEvent.type(dialog.getByLabelText("Cotización"), "1");
    await save(dialog);
    expect(await dialog.findByText("Ya hay un tipo de cambio de esta fuente para ese momento. Corrija ese o elija otra hora.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
  });

  it("opens filled in from the link of an operation that needs it, and leaves the link behind when closed", async () => {
    nav.query = "base=USD&quote=ARS&at=2026-12-05T13%3A30%3A00Z";
    await setup([]);
    const dialog = within(await screen.findByRole("dialog"));
    expect(selectTrigger("Moneda")).toHaveTextContent("USD");
    expect(selectTrigger("Cotizada en")).toHaveTextContent("ARS");
    expect(dialog.getByLabelText("Fecha")).toHaveValue("2026-12-05");
    expect(dialog.getByLabelText("Hora")).toHaveValue("13:30");
    await userEvent.type(dialog.getByLabelText("Cotización"), "1200");
    await save(dialog);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/l/${LEDGER_A}/rates`));
  });

  it("ignores what it does not understand in the link", async () => {
    nav.query = "base=NOPE&quote=ARS&at=yesterday";
    await setup([]);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText("Fecha")).toHaveValue("2026-12-23");
    await save(dialog);
    expect(await dialog.findByText("Elija una moneda.")).toBeInTheDocument();
  });
});

describe("correcting a rate", () => {
  it("requires choosing the rate it supersedes, among those in force", async () => {
    const { inputsOf } = await setup([OLD, FIXED, BANK]);
    const dialog = await openForm();
    await userEvent.click(dialog.getByRole("checkbox", { name: "Corrige un tipo de cambio que ya está en la lista" }));
    await userEvent.type(dialog.getByLabelText("Cotización"), "1410");
    await save(dialog);
    expect(await dialog.findByText("Elija el tipo de cambio que corrige.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
    expect(await optionsOf("Tipo de cambio a corregir")).toEqual(["1 USD = 1.400 ARS, central-bank, 3 dic 2026, 13:00", "1 USD = 1.300 ARS, manual, 1 dic 2026, 13:00"]);
    await choose("Tipo de cambio a corregir", "1 USD = 1.400 ARS, central-bank, 3 dic 2026, 13:00");
    await save(dialog);
    await waitFor(() => expect(inputsOf("rate.add")).toHaveLength(1));
    // Its own instant, to the millisecond, though the fields show minutes.
    expect(inputsOf("rate.add")[0]).toMatchObject({ base: "USD", quote: "ARS", source: "central-bank", rate: "1410", effectiveAt: BANK.effectiveAt, supersedesId: BANK.id });
  });

  it("starts from a row", async () => {
    const { inputsOf } = await setup([BANK]);
    const dialog = await openForm("Corregir 1 USD = 1.400 ARS, central-bank, 3 dic 2026, 13:00");
    expect(selectTrigger("Tipo de cambio a corregir")).toHaveTextContent("central-bank");
    fireEvent.change(dialog.getByLabelText("Cotización"), { target: { value: "1410" } });
    await save(dialog);
    await waitFor(() => expect(inputsOf("rate.add")[0]).toMatchObject({ supersedesId: BANK.id, rate: "1410" }));
  });
});
