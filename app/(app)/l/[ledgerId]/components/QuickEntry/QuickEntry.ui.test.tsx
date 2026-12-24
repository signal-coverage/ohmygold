import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOAST_API } from "@/components/ui/Toast/hooks";
import { account } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { AHORRO_ID, BANCO, CAMBIO_ID, CATEGORIES, COMIDA_ID, DOLARES, EFECTIVO, SUELDO_ID, WALLET_ACCOUNTS, movement, overview } from "@/lib/testing/wallet";
import type { TestWalletMovement } from "@/lib/testing/wallet";
import { clearField, dateValue, segmentsOf, typeDate } from "@/lib/testing/user";
import { HomeScreen } from "../HomeScreen";
import { QuickEntry, QuickEntryProvider, useQuickEntry } from ".";

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: "user_1" }) }));

const NOW = "2026-12-23T18:30:00.000Z";
/** `NOW` on a wall in Buenos Aires: what a movement dated "now" is sent with. */
const ON_THE_WALL = "2026-12-23T15:30:00.000Z";
const SAVED = { operationId: "new", replayed: false, warnings: [] };

const HANDLERS: ApiHandlers = {
  "wallet.overview": () => overview(),
  "wallet.movements": () => ({ items: [], hasMore: false }),
  "account.list": () => WALLET_ACCOUNTS,
  "category.list": () => CATEGORIES,
  "wallet.record": () => SAVED,
};

beforeEach(() => {
  vi.stubEnv("TZ", "America/Argentina/Buenos_Aires");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const later = (minutes: number) => vi.setSystemTime(new Date(Date.parse(NOW) + minutes * 60_000));
const panel = () => within(screen.getByRole("region", { name: /^(Nuevo|Editar) movimiento$/ }));

/** The answers of `wallet.record`, one per call; the last one repeats. An error is thrown. */
function answers(...list: unknown[]): ApiHandlers {
  let call = 0;
  return {
    "wallet.record": () => {
      const answer = list[Math.min(call++, list.length - 1)];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}
const refused = (appCode: string) => apiError("raw server text", { code: "UNPROCESSABLE_CONTENT", appCode });
const lost = () => new Error("Failed to fetch");

async function setup(handlers: ApiHandlers = {}, ledger = {}) {
  const view = await renderInLedger(<HomeScreen />, { ...HANDLERS, ...handlers }, ledger);
  await panel().findByRole("tab", { name: "Gasto" });
  const sent = () => view.inputsOf("wallet.record").map((input) => input.movement as Record<string, unknown>);
  return { ...view, sent };
}

const amountField = () => panel().getByRole("textbox", { name: /^Importe/ }) as HTMLInputElement;
const openTab = (name: string) => userEvent.click(panel().getByRole("tab", { name }));
const radio = (name: string) => panel().getByRole("radio", { name });
const save = () => userEvent.click(panel().getByRole("button", { name: /Guardar$/ }));

async function pick(label: string, option: string) {
  await userEvent.click(panel().getByRole("button", { name: new RegExp(label) }));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

async function offered(label: string) {
  await userEvent.click(panel().getByRole("button", { name: new RegExp(label) }));
  const names = (await screen.findAllByRole("option")).map((option) => option.textContent);
  await userEvent.keyboard("{Escape}");
  return names;
}

async function fillExpense(amount = "1.250,50") {
  await pick("Pagado con", "Efectivo (ARS)");
  await userEvent.click(radio("Comida"));
  await userEvent.type(amountField(), amount);
}

describe("an expense", () => {
  it("is sent with its account, category and amount, dated now, and leaves the panel empty", async () => {
    const { sent, inputsOf } = await setup();
    await fillExpense();
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    expect(inputsOf("wallet.record")[0]).toMatchObject({
      ledgerId: LEDGER_A,
      movement: { kind: "EXPENSE", accountId: EFECTIVO.accountId, categoryId: COMIDA_ID, amount: "1250.5", note: "", at: ON_THE_WALL },
    });
    expect(sent()[0]).not.toHaveProperty("rate");
    expect(sent()[0]).not.toHaveProperty("replaces");
    expect(radio("Comida")).not.toBeChecked();
    await waitFor(() => expect(inputsOf("wallet.overview").length).toBeGreaterThan(1));
    expect(inputsOf("wallet.movements").length).toBeGreaterThan(1);
  });

  it("sends the note, and the picked date at the time of day it is saved", async () => {
    const { sent } = await setup();
    await fillExpense("10");
    await typeDate("Fecha", "2026-12-20", panel());
    await userEvent.type(panel().getByLabelText("Nota (opcional)"), "  Verdulería ");
    later(30);
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ at: "2026-12-20T16:00:00.000Z", note: "Verdulería" });
  });

  it("is dated now when the date picked is today", async () => {
    const { sent } = await setup();
    await fillExpense("10");
    await typeDate("Fecha", "2026-12-20", panel());
    await typeDate("Fecha", "2026-12-23", panel());
    later(30);
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ at: "2026-12-23T16:00:00.000Z" });
  });

  it.each([
    ["emptied", () => clearField("Fecha", panel())],
    ["left half deleted", async () => {
      await userEvent.click(segmentsOf("Fecha", panel())[0]!);
      await userEvent.keyboard("{Backspace}{Backspace}");
    }],
  ])("is not sent with a date %s", async (_how, spoil) => {
    const { sent } = await setup();
    await fillExpense("10");
    await spoil();
    await save();
    expect(await panel().findByText("Ingrese una fecha que exista.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("is entered with no keypad and no time", async () => {
    await setup();
    expect(panel().queryByRole("group", { name: "Teclado del importe" })).not.toBeInTheDocument();
    expect(panel().queryByRole("group", { name: "Hora" })).not.toBeInTheDocument();
  });

  // At 1024 px the panel is 18rem wide, so each of the three columns has little room for a category's name.
  it("gives a category's name the width of its option, hyphenated as Spanish when a word is longer", async () => {
    await setup();
    const option = radio("Comida").closest("label")!;
    expect(option).toHaveClass("px-0.5");
    expect(within(option).getByText("Comida")).toHaveClass("hyphens-auto", "break-words");
  });

  it("offers the categories as one group of radios, which says when none is chosen", async () => {
    await setup();
    const group = panel().getByRole("radiogroup", { name: "Categoría" });
    await save();
    expect(group).toHaveAccessibleDescription("Elija una categoría.");
    expect(group).toHaveAttribute("aria-invalid", "true");
  });

  it("names the amount's currency after the account", async () => {
    await setup();
    expect(amountField()).toHaveAccessibleName("Importe (ARS)");
    await pick("Pagado con", "Dólares (USD)");
    expect(amountField()).toHaveAccessibleName("Importe (USD)");
  });

  it("is not sent without an account, a category and a positive amount", async () => {
    const { sent } = await setup();
    await save();
    expect(panel().getByText("Elija una cuenta.")).toBeInTheDocument();
    expect(panel().getByText("Elija una categoría.")).toBeInTheDocument();
    expect(panel().getByText("Ingrese un importe.")).toBeInTheDocument();
    await fillExpense("0");
    await save();
    expect(panel().getByText("Ingrese un importe mayor que cero.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("says when the account does not hold that much, and keeps what was typed", async () => {
    await setup(answers(refused("LOTS_INSUFFICIENT")));
    await fillExpense("500");
    await save();
    expect(await panel().findByRole("alert")).toHaveTextContent("La cuenta no tiene tanto en esa fecha");
    expect(amountField()).toHaveValue("500");
    expect(radio("Comida")).toBeChecked();
    expect(panel().getByRole("button", { name: /Pagado con/ })).toHaveTextContent("Efectivo (ARS)");
  });
});

describe("sending it again", () => {
  it("is the same request after a lost reply: the same instant and key", async () => {
    const { sent } = await setup(answers(lost(), SAVED));
    await fillExpense("10");
    await save();
    expect(await panel().findByRole("alert")).toHaveTextContent("No se pudo conectar");
    later(1);
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, second] = sent();
    expect(second).toEqual(first);
    expect(second).toMatchObject({ at: ON_THE_WALL, idempotencyKey: expect.stringMatching(/.{36}/) });
  });

  it("is the same request after a lost reply for a picked date too", async () => {
    const { sent } = await setup(answers(lost(), SAVED));
    await fillExpense("10");
    await typeDate("Fecha", "2026-12-20", panel());
    await save();
    await panel().findByRole("alert");
    later(1);
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, second] = sent();
    expect(second).toEqual(first);
    expect(second).toMatchObject({ at: "2026-12-20T15:30:00.000Z" });
  });

  it("is the same request when today is then picked by hand", async () => {
    const { sent } = await setup(answers(lost(), SAVED));
    await fillExpense("10");
    await save();
    await panel().findByRole("alert");
    later(30);
    await typeDate("Fecha", "2026-12-20", panel());
    await typeDate("Fecha", "2026-12-23", panel());
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, second] = sent();
    expect(second).toEqual(first);
  });

  it("is dated anew if the date changed meanwhile", async () => {
    const { sent } = await setup(answers(lost(), SAVED));
    await fillExpense("10");
    await save();
    await panel().findByRole("alert");
    later(60);
    await typeDate("Fecha", "2026-12-20", panel());
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ at: "2026-12-20T16:30:00.000Z" });
  });

  it("is a new one once saved", async () => {
    const { sent } = await setup();
    await fillExpense("10");
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    later(2);
    await fillExpense("10");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.at).toBe("2026-12-23T15:32:00.000Z");
    expect(sent()[1]!.idempotencyKey).not.toBe(sent()[0]!.idempotencyKey);
  });

  it("is one request for a double click", async () => {
    const { sent } = await setup({ "wallet.record": () => new Promise(() => {}) });
    await fillExpense("10");
    await userEvent.dblClick(panel().getByRole("button", { name: "Guardar" }));
    fireEvent.submit(panel().getByRole("form", { name: "Movimiento" }));
    expect(sent()).toHaveLength(1);
  });

  it("is dated when it is made after a refusal, which saved nothing", async () => {
    const { sent } = await setup(answers(refused("LOTS_INSUFFICIENT"), SAVED));
    await fillExpense("10");
    await save();
    await panel().findByRole("alert");
    later(60);
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    expect(sent()[1]).toMatchObject({ at: "2026-12-23T16:30:00.000Z", idempotencyKey: sent()[0]!.idempotencyKey });
  });

  it("is dated when it is made if the movement changed meanwhile", async () => {
    const { sent } = await setup(answers(lost(), SAVED));
    await fillExpense("10");
    await save();
    await panel().findByRole("alert");
    later(60);
    await userEvent.type(amountField(), "0");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ amount: "100", at: "2026-12-23T16:30:00.000Z" });
  });

  it("keeps its instant through a busy ledger, which says nothing of the attempt whose reply was lost", async () => {
    const busy = apiError("El libro estaba ocupado. Inténtelo de nuevo.", { code: "CONFLICT", appCode: "CONCURRENCY" });
    const { sent } = await setup(answers(lost(), busy, SAVED));
    await fillExpense("10");
    await save();
    expect(await panel().findByRole("alert")).toHaveTextContent("No se pudo conectar");
    later(30);
    await save();
    await waitFor(() => expect(panel().getByRole("alert")).toHaveTextContent("El libro estaba ocupado"));
    later(60);
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, second, third] = sent();
    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });

  it("is the person's choice when an earlier attempt was saved with other figures", async () => {
    const { sent } = await setup(answers(refused("IDEMPOTENCY_CONFLICT"), SAVED));
    await fillExpense("10");
    await save();
    const alert = await panel().findByRole("alert");
    expect(alert).toHaveTextContent("Ya se guardó un intento anterior");
    expect(alert).toHaveTextContent("Si es un movimiento distinto, confírmelo y después pulse «Guardar» para registrarlo. Antes puede revisar la lista de movimientos.");
    await userEvent.click(within(alert).getByRole("button", { name: "Es un movimiento distinto" }));
    expect(panel().queryByRole("alert")).not.toBeInTheDocument();
    expect(sent()).toHaveLength(1);
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]!.idempotencyKey).not.toBe(sent()[0]!.idempotencyKey);
  });
});

describe("an untouched date", () => {
  function KeptAlive() {
    const [isAway, setAway] = useState(false);
    return (
      <>
        <button onClick={() => setAway(!isAway)}>Salir o volver</button>
        <Activity mode={isAway ? "hidden" : "visible"}>
          <HomeScreen />
        </Activity>
      </>
    );
  }

  it("means now when the movement is saved, on a page kept alive since yesterday too", async () => {
    const view = await renderInLedger(<KeptAlive />, HANDLERS);
    await panel().findByRole("tab", { name: "Gasto" });
    expect(dateValue("Fecha", panel())).toBe("2026-12-23");
    await fillExpense("10");
    await userEvent.click(screen.getByRole("button", { name: "Salir o volver" }));
    later(24 * 60);
    await userEvent.click(screen.getByRole("button", { name: "Salir o volver" }));
    await waitFor(() => expect(dateValue("Fecha", panel())).toBe("2026-12-24"));
    expect(amountField()).toHaveValue("10");
    await save();
    await waitFor(() => expect(view.inputsOf("wallet.record")).toHaveLength(1));
    expect(view.inputsOf("wallet.record")[0]).toMatchObject({ movement: { at: "2026-12-24T15:30:00.000Z" } });
  });
});

describe("an income", () => {
  async function fillIncome(into: string) {
    await openTab("Ingreso");
    await pick("Recibido en", into);
    await userEvent.click(radio("Sueldo"));
    await userEvent.type(amountField(), "100");
  }

  it("has its own account label and categories", async () => {
    const { sent } = await setup();
    await openTab("Ingreso");
    expect(panel().queryByRole("radio", { name: "Comida" })).not.toBeInTheDocument();
    await fillIncome("Banco (ARS)");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "INCOME", accountId: BANCO.accountId, categoryId: SUELDO_ID, amount: "100" });
    expect(sent()[0]).not.toHaveProperty("rate");
  });

  it("asks for the rate only when the server has none for that currency", async () => {
    const { sent } = await setup(answers(refused("RATE_NOT_FOUND"), SAVED));
    await fillIncome("Dólares (USD)");
    expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
    await save();
    const rate = await panel().findByRole("textbox", { name: "Valor del cambio" });
    expect(rate).toHaveAccessibleDescription(/Cuántos ARS vale 1 USD/);
    await save();
    expect(sent()).toHaveLength(1);
    expect(panel().getByText(/Ingrese un tipo de cambio mayor que cero/)).toBeInTheDocument();
    await userEvent.type(rate, "1.200");
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    expect(sent()[0]).not.toHaveProperty("rate");
    expect(sent()[1]).toMatchObject({ kind: "INCOME", accountId: DOLARES.accountId, amount: "100", rate: "1200" });
    expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
  });

  it("does not carry that rate to an account in the functional currency", async () => {
    const { sent } = await setup(answers(refused("RATE_NOT_FOUND"), SAVED));
    await fillIncome("Dólares (USD)");
    await save();
    await userEvent.type(await panel().findByRole("textbox", { name: "Valor del cambio" }), "1200");
    await pick("Recibido en", "Banco (ARS)");
    expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).not.toHaveProperty("rate");
  });
});

describe("a move between own accounts", () => {
  const rate = () => panel().getByRole("textbox", { name: "Valor del cambio" });
  const received = () => panel().getByRole("textbox", { name: /^Recibe \(/ });

  const chooseCategory = () => userEvent.click(panel().getByRole("radio"));
  async function fillMove(from: string, to: string, amount: string) {
    await openTab("Mover");
    await pick("Desde", from);
    await pick("Hacia", to);
    await chooseCategory();
    await userEvent.type(amountField(), amount);
  }

  it("is filed under a transfer category, and in one currency has no rate", async () => {
    const { sent } = await setup();
    await fillMove("Banco (ARS)", "Efectivo (ARS)", "100");
    expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", accountId: BANCO.accountId, toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, amount: "100", note: "", at: ON_THE_WALL });
    expect(sent()[0]).not.toHaveProperty("received");
  });

  it("works out what arrives from the rate", async () => {
    const { sent } = await setup();
    await fillMove("Banco (ARS)", "Dólares (USD)", "120000");
    expect(received()).toHaveValue("");
    await userEvent.type(rate(), "1200");
    expect(received()).toHaveValue("100");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", toAccountId: DOLARES.accountId, categoryId: CAMBIO_ID, amount: "120000", received: "100" });
    expect(sent()[0]).not.toHaveProperty("rate");
  });

  it("keeps what arrived as typed, until the amount or the rate changes", async () => {
    const { sent } = await setup();
    await fillMove("Banco (ARS)", "Dólares (USD)", "120000");
    await userEvent.type(rate(), "1200");
    await userEvent.clear(received());
    await userEvent.type(received(), "99");
    expect(received()).toHaveValue("99");
    await userEvent.type(panel().getByLabelText("Nota (opcional)"), "Ahorro");
    expect(received()).toHaveValue("99");
    await userEvent.type(rate(), "0");
    expect(received()).toHaveValue("10");
    await userEvent.clear(received());
    await userEvent.type(received(), "7");
    await userEvent.type(amountField(), "0");
    expect(received()).toHaveValue("100");
    await userEvent.clear(received());
    await userEvent.type(received(), "99,5");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ amount: "1200000", received: "99.5", note: "Ahorro" });
  });

  it("takes what arrived by hand with no rate at all", async () => {
    const { sent } = await setup();
    await fillMove("Dólares (USD)", "Banco (ARS)", "10");
    await userEvent.type(received(), "11.505");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ amount: "10", received: "11505" });
  });

  it("is not sent between currencies without the rate or what arrived", async () => {
    const { sent } = await setup();
    await fillMove("Banco (ARS)", "Dólares (USD)", "120000");
    await save();
    expect(panel().getByText(/Ingrese un tipo de cambio mayor que cero/)).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("offers the same currency and the functional one, and any from the functional one", async () => {
    const euros = account(120, { name: "Euros", kind: "ASSET", currency: "EUR", subtype: "BANK" });
    await setup({ "account.list": () => [...WALLET_ACCOUNTS, euros] });
    await openTab("Mover");
    await pick("Desde", "Dólares (USD)");
    expect(await offered("Hacia")).toEqual(["Banco (ARS)", "Efectivo (ARS)"]);
    await pick("Desde", "Banco (ARS)");
    expect(await offered("Hacia")).toEqual(["Efectivo (ARS)", "Dólares (USD)", "Euros (EUR)"]);
  });

  it("forgets a rate once it would price another currency", async () => {
    const euros = account(120, { name: "Euros", kind: "ASSET", currency: "EUR", subtype: "BANK" });
    const currencies = ["ARS", "USD", "EUR"].map((code) => ({ code, kind: "FIAT" as const, scale: 2 }));
    await setup({ "account.list": () => [...WALLET_ACCOUNTS, euros] }, { currencies });
    await fillMove("Banco (ARS)", "Dólares (USD)", "10");
    await userEvent.type(rate(), "1200");
    await pick("Hacia", "Euros (EUR)");
    expect(rate()).toHaveValue("");
    expect(received()).toHaveValue("");
  });

  it("forgets a destination that no longer fits the source, and keeps the rate of the same currency", async () => {
    const { sent } = await setup();
    await fillMove("Banco (ARS)", "Dólares (USD)", "10");
    await userEvent.type(rate(), "1200");
    await pick("Desde", "Efectivo (ARS)");
    expect(rate()).toHaveValue("1200");
    await pick("Desde", "Dólares (USD)");
    expect(panel().getByRole("button", { name: /Hacia/ })).toHaveTextContent("Seleccione una opción");
    await pick("Hacia", "Banco (ARS)");
    await chooseCategory();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ accountId: DOLARES.accountId, toAccountId: BANCO.accountId, received: "12000" });
  });
});

describe("categories", () => {
  const NEW_ID = "00000000-0000-4000-8000-000000000999";
  type NewCategory = { type: (typeof CATEGORIES)[number]["type"]; name: string };

  /** A list that gains whatever is created, when `create` answers. */
  function categoryBook(initial = CATEGORIES, create: () => Promise<void> = async () => {}): ApiHandlers {
    let categories = initial;
    return {
      "category.list": () => categories,
      "category.create": async (input: NewCategory) => {
        await create();
        categories = [...categories, { id: NEW_ID, type: input.type, name: input.name, icon: "other", colour: "neutral", movements: 0 }];
        return { id: NEW_ID };
      },
    };
  }
  const offeredCategories = () => panel().queryAllByRole("radio").map((input) => input.closest("label")!.textContent);
  const addNew = () => userEvent.click(panel().getByRole("button", { name: "+ Nueva" }));
  const dialog = () => within(screen.getByRole("dialog", { name: "Nueva categoría" }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  it("offers the categories of the chosen kind", async () => {
    await setup();
    expect(offeredCategories()).toEqual(["Comida"]);
    await openTab("Ingreso");
    expect(offeredCategories()).toEqual(["Sueldo"]);
  });

  it.each([
    ["Gasto", "Todavía no hay categorías de gastos."],
    ["Ingreso", "Todavía no hay categorías de ingresos."],
  ])("says there are none under %s and offers a new one", async (tab, text) => {
    await setup(categoryBook([]));
    await openTab(tab);
    expect(panel().getByText(text)).toBeInTheDocument();
    expect(panel().getByRole("button", { name: "+ Nueva" })).toBeInTheDocument();
    await save();
    expect(panel().getByText("Elija una categoría.")).toBeInTheDocument();
  });

  it.each([
    ["Efectivo (ARS)", "Todavía no hay categorías de transferencias."],
    ["Dólares (USD)", "Todavía no hay categorías de conversiones."],
  ])("says there are none for a move to %s", async (to, text) => {
    await setup(categoryBook([]));
    await openTab("Mover");
    await pick("Desde", "Banco (ARS)");
    await pick("Hacia", to);
    expect(panel().getByText(text)).toBeInTheDocument();
  });

  it("creates one from the panel without saving the movement, and chooses it", async () => {
    const { sent, inputsOf } = await setup(categoryBook([]));
    await userEvent.type(amountField(), "10");
    await addNew();
    await userEvent.type(dialog().getByLabelText("Nombre"), "Mascotas");
    await userEvent.click(dialog().getByRole("button", { name: "Guardar" }));
    await closed();
    expect(radio("Mascotas")).toBeChecked();
    expect(inputsOf("category.create")).toEqual([{ ledgerId: LEDGER_A, type: "EXPENSE", name: "Mascotas", icon: "other", colour: "neutral" }]);
    expect(amountField()).toHaveValue("10");
    expect(sent()).toHaveLength(0);
    expect(panel().queryByText("Elija una cuenta.")).not.toBeInTheDocument();
  });

  // A submit bubbles through a portal to the forms above it in the React tree.
  it("does not save the movement when the new category is sent with Enter", async () => {
    const { sent } = await setup(categoryBook([]));
    await fillExpenseWithoutCategory();
    await addNew();
    await userEvent.type(dialog().getByLabelText("Nombre"), "Mascotas{Enter}");
    await closed();
    expect(sent()).toHaveLength(0);
  });

  async function fillExpenseWithoutCategory() {
    await pick("Pagado con", "Efectivo (ARS)");
    await userEvent.type(amountField(), "10");
  }

  it("creates one in the list of the move's two accounts", async () => {
    const { inputsOf } = await setup(categoryBook());
    await openTab("Mover");
    await pick("Desde", "Banco (ARS)");
    await pick("Hacia", "Dólares (USD)");
    await addNew();
    await userEvent.type(dialog().getByLabelText("Nombre"), "Ahorro en dólares");
    await userEvent.click(dialog().getByRole("button", { name: "Guardar" }));
    await closed();
    expect(radio("Ahorro en dólares")).toBeChecked();
    expect(inputsOf("category.create")[0]).toMatchObject({ type: "CONVERSION" });
  });

  it("chooses nothing when the new one is saved after the person cancelled", async () => {
    let answer: () => void = () => {};
    const { inputsOf } = await setup(categoryBook(CATEGORIES, () => new Promise((resolve) => (answer = resolve))));
    await addNew();
    await userEvent.type(dialog().getByLabelText("Nombre"), "Mascotas");
    await userEvent.click(dialog().getByRole("button", { name: "Guardar" }));
    await userEvent.click(dialog().getByRole("button", { name: "Cancelar" }));
    await closed();
    // Opened again before the answer: the late one is not of this sitting either.
    await addNew();
    answer();
    await waitFor(() => expect(inputsOf("category.list")).toHaveLength(2));
    // Lets the answered save run to its end.
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    await userEvent.click(dialog().getByRole("button", { name: "Cancelar" }));
    await closed();
    expect(radio("Mascotas")).not.toBeChecked();
    expect(radio("Comida")).not.toBeChecked();
  });

  it("offers the transfer or the conversion list once both accounts are chosen", async () => {
    await setup();
    await openTab("Mover");
    expect(offeredCategories()).toEqual([]);
    expect(panel().queryByRole("button", { name: "+ Nueva" })).not.toBeInTheDocument();
    await pick("Desde", "Banco (ARS)");
    expect(offeredCategories()).toEqual([]);
    await pick("Hacia", "Efectivo (ARS)");
    expect(offeredCategories()).toEqual(["Ahorro"]);
    await pick("Hacia", "Dólares (USD)");
    expect(offeredCategories()).toEqual(["Cambio"]);
  });

  it("drops the chosen category when a move turns from one currency into two", async () => {
    const { sent } = await setup();
    await openTab("Mover");
    await pick("Desde", "Banco (ARS)");
    await pick("Hacia", "Efectivo (ARS)");
    await userEvent.click(radio("Ahorro"));
    await userEvent.type(amountField(), "100");
    await pick("Hacia", "Dólares (USD)");
    await userEvent.type(panel().getByRole("textbox", { name: "Valor del cambio" }), "1200");
    await save();
    expect(panel().getByText("Elija una categoría.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
    await pick("Hacia", "Efectivo (ARS)");
    expect(radio("Ahorro")).not.toBeChecked();
  });

  it("does not offer the panel until the categories are read", async () => {
    await renderInLedger(<HomeScreen />, {
      ...HANDLERS,
      "category.list": () => {
        throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
      },
    });
    expect(await panel().findByRole("alert")).toHaveTextContent("No se pudieron cargar las categorías");
    expect(panel().queryByRole("tab", { name: "Gasto" })).not.toBeInTheDocument();
  });
});

describe("editing a movement", () => {
  const EXPENSE = movement({ draft: { kind: "EXPENSE", accountId: BANCO.accountId, categoryId: COMIDA_ID, amount: "250.5", note: "Supermercado" } });

  function Edit({ target }: { target: TestWalletMovement }) {
    const { startEdit, cancelEdit, editing } = useQuickEntry();
    return (
      <>
        <button onClick={() => startEdit(target)}>Editar este</button>
        <button onClick={cancelEdit}>Dejar de editar</button>
        <p>{editing === undefined ? "sin edición" : `editando ${editing.operationId}`}</p>
      </>
    );
  }

  async function setupEdit(target: TestWalletMovement = EXPENSE, handlers: ApiHandlers = {}) {
    const view = await renderInLedger(
      <QuickEntryProvider>
        <Edit target={target} />
        <QuickEntry />
      </QuickEntryProvider>,
      { ...HANDLERS, ...handlers },
    );
    await panel().findByRole("tab", { name: "Gasto" });
    const sent = () => view.inputsOf("wallet.record").map((input) => input.movement as Record<string, unknown>);
    return { ...view, sent };
  }
  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

  it("fills the panel with it and saves a replacement with its own date", async () => {
    const { sent } = await setupEdit();
    await press("Editar este");
    expect(screen.getByText(`editando ${EXPENSE.operationId}`)).toBeInTheDocument();
    expect(panel().getByRole("tab", { name: "Gasto" })).toHaveAttribute("aria-selected", "true");
    expect(panel().getByRole("button", { name: /Pagado con/ })).toHaveTextContent("Banco (ARS)");
    expect(radio("Comida")).toBeChecked();
    expect(amountField()).toHaveValue("250,5");
    expect(panel().getByLabelText("Nota (opcional)")).toHaveValue("Supermercado");
    expect(dateValue("Fecha", panel())).toBe("2026-12-22");
    await userEvent.clear(amountField());
    await userEvent.type(amountField(), "300");
    await save();
    await waitFor(() => expect(screen.getByText("sin edición")).toBeInTheDocument());
    expect(sent()[0]).toMatchObject({ replaces: EXPENSE.operationId, amount: "300", at: EXPENSE.effectiveAt, note: "Supermercado" });
    expect(amountField()).toHaveValue("");
  });

  /** Saved at 18:00:42.123: finer than any field shows. */
  const PRECISE = movement({ effectiveAt: "2026-12-22T18:00:42.123Z", draft: EXPENSE.draft });

  it.each([
    ["its own instant, to the millisecond, while its date is untouched", [], "2026-12-22T18:00:42.123Z"],
    ["its own time of day on another date", ["2026-12-15"], "2026-12-15T18:00:42.123Z"],
    ["its own instant once its date is put back", ["2026-12-15", "2026-12-22"], "2026-12-22T18:00:42.123Z"],
  ])("keeps %s", async (_what, dates, at) => {
    const { sent } = await setupEdit(PRECISE);
    await press("Editar este");
    for (const date of dates) await typeDate("Fecha", date, panel());
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ replaces: PRECISE.operationId, at });
  });

  it("opens the tab of its kind, and keeps what arrived in a move between currencies", async () => {
    const move = movement({
      type: "CONVERSION",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: DOLARES.accountId, categoryId: CAMBIO_ID, amount: "120000", received: "100.5", note: "" },
    });
    const { sent } = await setupEdit(move);
    await press("Editar este");
    expect(panel().getByRole("tab", { name: "Mover" })).toHaveAttribute("aria-selected", "true");
    expect(panel().getByRole("textbox", { name: /^Recibe \(/ })).toHaveValue("100,5");
    expect(radio("Cambio")).toBeChecked();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", categoryId: CAMBIO_ID, received: "100.5", replaces: move.operationId });
  });

  it("is left by cancelling, which empties the panel and renews the key", async () => {
    const { sent } = await setupEdit(EXPENSE, answers(lost(), SAVED));
    await press("Editar este");
    await save();
    await panel().findByRole("alert");
    await press("Dejar de editar");
    expect(screen.getByText("sin edición")).toBeInTheDocument();
    expect(amountField()).toHaveValue("");
    expect(panel().queryByRole("alert")).not.toBeInTheDocument();
    await fillExpense("10");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).not.toHaveProperty("replaces");
    expect(sent()[1]!.at).toBe(ON_THE_WALL);
    expect(sent()[1]!.idempotencyKey).not.toBe(sent()[0]!.idempotencyKey);
  });

  it("does not offer to record an edit a second time as another movement", async () => {
    await setupEdit(EXPENSE, answers(refused("IDEMPOTENCY_CONFLICT")));
    await press("Editar este");
    await save();
    expect(await panel().findByRole("alert")).toHaveTextContent("Ya se guardó un intento anterior");
    expect(panel().queryByRole("button", { name: "Es un movimiento distinto" })).not.toBeInTheDocument();
  });

  it("is neither started nor cancelled while a save is in flight, which would overwrite the panel when it ends", async () => {
    let reply: (value: unknown) => void = () => {};
    await setupEdit(EXPENSE, { "wallet.record": () => new Promise((resolve) => (reply = resolve)) });
    await fillExpense("10");
    await save();
    await press("Editar este");
    expect(screen.getByText("sin edición")).toBeInTheDocument();
    expect(amountField()).toHaveValue("10");
    await press("Dejar de editar");
    expect(amountField()).toHaveValue("10");
    reply(SAVED);
    await waitFor(() => expect(amountField()).toHaveValue(""));
    await press("Editar este");
    expect(screen.getByText(`editando ${EXPENSE.operationId}`)).toBeInTheDocument();
  });

  it("does nothing for a movement the panel cannot hold", async () => {
    await setupEdit(movement({ draft: undefined }));
    await press("Editar este");
    expect(screen.getByText("sin edición")).toBeInTheDocument();
    expect(amountField()).toHaveValue("");
  });

  describe("of its category", () => {
    const HOGAR_ID = "00000000-0000-4000-8000-000000000998";
    const DIVISAS_ID = "00000000-0000-4000-8000-000000000997";
    const MORE: typeof CATEGORIES = [
      ...CATEGORIES,
      { id: HOGAR_ID, type: "EXPENSE", name: "Hogar", icon: "other", colour: "neutral", movements: 0 },
      { id: DIVISAS_ID, type: "CONVERSION", name: "Divisas", icon: "other", colour: "neutral", movements: 0 },
    ];
    const conversion = (received: string) =>
      movement({
        type: "CONVERSION",
        direction: "MOVE",
        draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: DOLARES.accountId, categoryId: CAMBIO_ID, amount: "120000", received, note: "" },
      });

    afterEach(() => vi.restoreAllMocks());

    async function relabelling(target: TestWalletMovement = EXPENSE, handlers: ApiHandlers = {}) {
      const view = await setupEdit(target, { "category.list": () => MORE, "category.assign": () => undefined, ...handlers });
      await press("Editar este");
      return view;
    }
    const saved = () => waitFor(() => expect(screen.getByText("sin edición")).toBeInTheDocument());
    const note = () => panel().getByLabelText("Nota (opcional)");
    const rate = () => panel().getByRole("textbox", { name: "Valor del cambio" });
    const received = () => panel().getByRole("textbox", { name: /^Recibe \(/ });
    async function retype(field: HTMLElement, text: string) {
      await userEvent.clear(field);
      await userEvent.type(field, text);
    }

    it("saves only the category when nothing else changed", async () => {
      const success = vi.spyOn(TOAST_API, "success");
      const { sent, inputsOf } = await relabelling();
      await userEvent.click(radio("Hogar"));
      await save();
      await saved();
      expect(inputsOf("category.assign")).toEqual([{ ledgerId: LEDGER_A, operationId: EXPENSE.operationId, categoryId: HOGAR_ID }]);
      expect(sent()).toHaveLength(0);
      expect(success).toHaveBeenCalledExactlyOnceWith("Cambios guardados");
      expect(amountField()).toHaveValue("");
      await waitFor(() => expect(inputsOf("category.list").length).toBeGreaterThan(1));
    });

    it.each([
      ["its amount is written another way", () => retype(amountField(), "250,50")],
      [
        "another date is picked and put back",
        async () => {
          await typeDate("Fecha", "2026-12-15", panel());
          await typeDate("Fecha", "2026-12-22", panel());
        },
      ],
      ["its note only gains spaces", () => userEvent.type(note(), "  ")],
      [
        "a visit to another tab leaves a destination behind",
        async () => {
          await openTab("Mover");
          await pick("Hacia", "Efectivo (ARS)");
          await openTab("Gasto");
        },
      ],
    ])("still saves only the category when %s", async (_what, touch) => {
      const { sent, inputsOf } = await relabelling();
      await touch();
      await userEvent.click(radio("Hogar"));
      await save();
      await saved();
      expect(inputsOf("category.assign")).toHaveLength(1);
      expect(sent()).toHaveLength(0);
    });

    it.each([
      ["what arrived is untouched", "100.5", async () => {}],
      ["a typed rate gives what had arrived", "100", () => userEvent.type(rate(), "1200")],
      ["what arrived is written another way", "100.5", () => retype(received(), "100,50")],
    ])("saves only the category of a move between currencies when %s", async (_what, arrived, touch) => {
      const target = conversion(arrived);
      const { sent, inputsOf } = await relabelling(target);
      await touch();
      await userEvent.click(radio("Divisas"));
      await save();
      await saved();
      expect(inputsOf("category.assign")).toEqual([{ ledgerId: LEDGER_A, operationId: target.operationId, categoryId: DIVISAS_ID }]);
      expect(sent()).toHaveLength(0);
    });

    it.each([
      ["the amount", () => retype(amountField(), "300"), { amount: "300" }],
      ["the account", () => pick("Pagado con", "Efectivo (ARS)"), { accountId: EFECTIVO.accountId }],
      ["the date", () => typeDate("Fecha", "2026-12-15", panel()), { at: "2026-12-15T18:00:00.000Z" }],
      ["the note", () => userEvent.type(note(), " del centro"), { note: "Supermercado del centro" }],
    ])("records an edit when %s changes too, with the chosen category", async (_what, change, changed) => {
      const { sent, inputsOf } = await relabelling();
      await change();
      await userEvent.click(radio("Hogar"));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ ...changed, categoryId: HOGAR_ID, replaces: EXPENSE.operationId })]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it.each([
      ["what arrived", "Divisas", () => retype(received(), "101"), { received: "101" }],
      ["the destination", "Ahorro", () => pick("Hacia", "Efectivo (ARS)"), { toAccountId: EFECTIVO.accountId }],
    ])("records an edit of a move when %s changes too", async (_what, category, change, changed) => {
      const { sent, inputsOf } = await relabelling(conversion("100"));
      await change();
      await userEvent.click(radio(category));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining(changed)]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("records an edit when the movement turns into another kind", async () => {
      const { sent, inputsOf } = await relabelling();
      await openTab("Ingreso");
      await userEvent.click(radio("Sueldo"));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ kind: "INCOME", categoryId: SUELDO_ID, replaces: EXPENSE.operationId })]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("shows the refusal of a locked period", async () => {
      const { sent } = await relabelling(EXPENSE, {
        "category.assign": () => {
          throw apiError("2026-12-22 is on or before the lock date 2026-12-22", { code: "UNPROCESSABLE_CONTENT", appCode: "PERIOD_LOCKED" });
        },
      });
      await userEvent.click(radio("Hogar"));
      await save();
      expect(await panel().findByRole("alert")).toHaveTextContent("Esa fecha está en un período bloqueado");
      expect(screen.getByText(`editando ${EXPENSE.operationId}`)).toBeInTheDocument();
      expect(radio("Hogar")).toBeChecked();
      expect(sent()).toHaveLength(0);
    });

    it("forgets the duplicate warning of the save before it", async () => {
      const duplicate = { ...SAVED, warnings: [{ operationId: "other", reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }] };
      await setupEdit(EXPENSE, { "category.list": () => MORE, "category.assign": () => undefined, "wallet.record": () => duplicate });
      await fillExpense("10");
      await save();
      expect(await panel().findByText("Puede que sea un duplicado")).toBeInTheDocument();
      await press("Editar este");
      await userEvent.click(radio("Hogar"));
      await save();
      await saved();
      expect(panel().queryByText("Puede que sea un duplicado")).not.toBeInTheDocument();
    });
  });
});

describe("a ledger that can only be read", () => {
  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("lets %s save nothing", async (_who, ledger) => {
    const { sent } = await setup({}, ledger);
    expect(panel().getByRole("button", { name: "Guardar" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(panel().getByRole("button", { name: "+ Nueva" }));
    expect(panel().getByRole("button", { name: "+ Nueva" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await fillExpense("10");
    fireEvent.submit(panel().getByRole("form", { name: "Movimiento" }));
    expect(sent()).toHaveLength(0);
  });
});
