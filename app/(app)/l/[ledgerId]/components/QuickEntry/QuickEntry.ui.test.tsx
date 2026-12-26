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
import { clearField, dateValue, quickUser, segmentsOf, typeDate } from "@/lib/testing/user";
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
const openTab = (name: string) => quickUser().click(panel().getByRole("tab", { name }));
const radio = (name: string) => panel().getByRole("radio", { name });
const save = () => quickUser().click(panel().getByRole("button", { name: /Guardar$/ }));

async function pick(label: string, option: string) {
  await quickUser().click(panel().getByRole("button", { name: new RegExp(label) }));
  await quickUser().click(await screen.findByRole("option", { name: option }));
}

async function offered(label: string) {
  await quickUser().click(panel().getByRole("button", { name: new RegExp(label) }));
  const names = (await screen.findAllByRole("option")).map((option) => option.textContent);
  await quickUser().keyboard("{Escape}");
  return names;
}

async function fillExpense(amount = "1.250,50") {
  await pick("Pagado con", "Efectivo (ARS)");
  await userEvent.click(radio("Comida"));
  await userEvent.type(amountField(), amount);
}

describe("an expense", () => {
  it("asks for an amount in the first currency in order until an account says which", async () => {
    await setup({}, { currencies: [{ code: "USD", kind: "FIAT", scale: 2 }, { code: "ARS", kind: "FIAT", scale: 2 }] });
    expect(amountField()).toHaveAccessibleName(/^Importe \(USD\)/);
    await pick("Pagado con", "Efectivo (ARS)");
    expect(amountField()).toHaveAccessibleName(/^Importe \(ARS\)/);
  });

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
    await setup(answers(refused("ACCOUNT_CLOSED")));
    await fillExpense("500");
    await save();
    expect(await panel().findByRole("alert")).toHaveTextContent("Una de estas cuentas está cerrada");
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
    const { sent } = await setup(answers(refused("ACCOUNT_CLOSED"), SAVED));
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

  it("asks no rate of a foreign currency", async () => {
    const { sent } = await setup();
    await fillIncome("Dólares (USD)");
    expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "INCOME", accountId: DOLARES.accountId, amount: "100" });
    expect(sent()[0]).not.toHaveProperty("rate");
  });
});

describe("the tabs", () => {
  it("have no rate field, whatever the currencies", async () => {
    await setup();
    const noRate = () => expect(panel().queryByRole("textbox", { name: "Valor del cambio" })).not.toBeInTheDocument();
    await pick("Pagado con", "Dólares (USD)");
    noRate();
    await openTab("Ingreso");
    noRate();
    await openTab("Transferir");
    noRate();
    await openTab("Convertir");
    await pick("Hacia", "Banco (ARS)");
    noRate();
  });

  it("are one for each kind of movement, in this order", async () => {
    await setup();
    expect(panel().getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Gasto", "Ingreso", "Transferir", "Convertir"]);
  });

  // At 1024 px the column is 18rem wide: at their usual size the last tab is scrolled out of sight.
  it("are narrowed so that the four stay in sight in the panel", async () => {
    await setup();
    for (const tab of panel().getAllByRole("tab")) expect(tab).toHaveClass("px-1.5", "text-xs");
  });
});

const rateLine = () => panel().queryByText(/^1 [A-Z]+ = /);
const received = () => panel().getByRole("textbox", { name: /^Recibe \(/ });
const destination = () => panel().getByRole("button", { name: /Hacia/ });
const chooseCategory = () => quickUser().click(panel().getByRole("radio"));
const euros = account(120, { name: "Euros", kind: "ASSET", currency: "EUR", subtype: "BANK" });
const moreDollars = account(121, { name: "Caja en dólares", kind: "ASSET", currency: "USD", subtype: "CASH" });
const bitcoin = account(123, { name: "Bitcoin", kind: "ASSET", currency: "BTC", subtype: "CRYPTO_WALLET" });
const CURRENCIES = [
  { code: "ARS", kind: "FIAT" as const, scale: 2 },
  { code: "USD", kind: "FIAT" as const, scale: 2 },
  { code: "EUR", kind: "FIAT" as const, scale: 2 },
  { code: "BTC", kind: "CRYPTO" as const, scale: 8 },
];
const withAccounts = (...more: typeof WALLET_ACCOUNTS): ApiHandlers => ({ "account.list": () => [...WALLET_ACCOUNTS, ...more] });

async function fillMove(tab: "Transferir" | "Convertir", from: string, to: string, amount: string) {
  await openTab(tab);
  await pick("Desde", from);
  await pick("Hacia", to);
  await chooseCategory();
  await quickUser().type(amountField(), amount);
}

describe("a transfer between own accounts", () => {
  it("is filed under a transfer category, and asks nothing of what arrives", async () => {
    const { sent } = await setup();
    await fillMove("Transferir", "Banco (ARS)", "Efectivo (ARS)", "100");
    expect(panel().queryByRole("textbox", { name: /^Recibe \(/ })).not.toBeInTheDocument();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", accountId: BANCO.accountId, toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, amount: "100", note: "", at: ON_THE_WALL });
    expect(sent()[0]).not.toHaveProperty("received");
  });

  it("offers only the other accounts in the currency of the one it leaves", async () => {
    await setup(withAccounts(euros, moreDollars));
    await openTab("Transferir");
    await pick("Desde", "Dólares (USD)");
    expect(await offered("Hacia")).toEqual(["Caja en dólares (USD)"]);
    await pick("Desde", "Banco (ARS)");
    expect(await offered("Hacia")).toEqual(["Efectivo (ARS)"]);
  });

  it("says so when no other account holds that currency", async () => {
    const { sent } = await setup();
    await openTab("Transferir");
    await pick("Desde", "Dólares (USD)");
    expect(panel().getByText("No tiene otra cuenta en USD para recibir la transferencia.")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /Hacia/ })).not.toBeInTheDocument();
    await save();
    expect(sent()).toHaveLength(0);
  });

  it("says so before an account is chosen, when no two share a currency", async () => {
    await setup({ "account.list": () => WALLET_ACCOUNTS.filter((a) => a.id !== EFECTIVO.accountId) });
    await openTab("Transferir");
    expect(panel().getByText("No tiene dos cuentas en la misma moneda para transferir.")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /Hacia/ })).not.toBeInTheDocument();
  });

  it("forgets a destination that no longer fits the source", async () => {
    await setup(withAccounts(moreDollars));
    await openTab("Transferir");
    await pick("Desde", "Banco (ARS)");
    await pick("Hacia", "Efectivo (ARS)");
    await pick("Desde", "Dólares (USD)");
    expect(destination()).toHaveTextContent("Seleccione una opción");
    await pick("Desde", "Banco (ARS)");
    expect(destination()).toHaveTextContent("Seleccione una opción");
  });
});

describe("a conversion between own accounts", () => {
  it("starts with nothing received, and shows the rate once both figures are typed", async () => {
    const { sent } = await setup();
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "120000");
    expect(received()).toHaveValue("");
    expect(rateLine()).not.toBeInTheDocument();
    await quickUser().type(received(), "100");
    expect(rateLine()).toHaveTextContent("1 USD = 1.200 ARS");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", toAccountId: DOLARES.accountId, categoryId: CAMBIO_ID, amount: "120000", received: "100" });
    expect(sent()[0]).not.toHaveProperty("rate");
  });

  it("keeps what arrived as typed when the amount changes, and works the rate out again", async () => {
    const { sent } = await setup();
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "120000");
    await quickUser().type(received(), "99,5");
    await quickUser().type(amountField(), "0");
    await quickUser().type(panel().getByLabelText("Nota (opcional)"), "Ahorro");
    expect(received()).toHaveValue("99,5");
    expect(rateLine()).toHaveTextContent("1 USD = 12.060,30150754 ARS");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ amount: "1200000", received: "99.5", note: "Ahorro" });
  });

  it("is not sent without what arrived", async () => {
    const { sent } = await setup();
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "120000");
    await save();
    expect(panel().getByText("Indique cuánto recibió.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("offers every account in another currency", async () => {
    await setup(withAccounts(euros, moreDollars, bitcoin), { currencies: CURRENCIES });
    await openTab("Convertir");
    await pick("Desde", "Dólares (USD)");
    expect(await offered("Hacia")).toEqual(["Banco (ARS)", "Efectivo (ARS)", "Euros (EUR)", "Bitcoin (BTC)"]);
    await pick("Desde", "Banco (ARS)");
    expect(await offered("Hacia")).toEqual(["Dólares (USD)", "Euros (EUR)", "Caja en dólares (USD)", "Bitcoin (BTC)"]);
  });

  it("converts one foreign currency into another", async () => {
    const { sent } = await setup(withAccounts(bitcoin), { currencies: CURRENCIES });
    await fillMove("Convertir", "Dólares (USD)", "Bitcoin (BTC)", "1000");
    await quickUser().type(received(), "0,0125");
    expect(rateLine()).toHaveTextContent("1 BTC = 80.000 USD");
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ accountId: DOLARES.accountId, toAccountId: bitcoin.id, amount: "1000", received: "0.0125" });
  });

  it("says so when every account holds the same currency", async () => {
    await setup({ "account.list": () => WALLET_ACCOUNTS.filter((a) => a.id !== DOLARES.accountId) });
    await openTab("Convertir");
    expect(panel().getByText("No tiene un par de cuentas para convertir: necesita dos en monedas distintas.")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /Hacia/ })).not.toBeInTheDocument();
    await pick("Desde", "Banco (ARS)");
    expect(panel().getByText("No tiene cuentas en otra moneda para recibir la conversión.")).toBeInTheDocument();
    expect(panel().queryByRole("button", { name: /Hacia/ })).not.toBeInTheDocument();
  });

  it("forgets what arrived once it would be in another currency", async () => {
    await setup(withAccounts(euros, moreDollars), { currencies: CURRENCIES });
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "10");
    await quickUser().type(received(), "1");
    await pick("Hacia", "Caja en dólares (USD)");
    await pick("Desde", "Efectivo (ARS)");
    expect(received()).toHaveValue("1");
    await pick("Hacia", "Euros (EUR)");
    expect(received()).toHaveValue("");
  });

  it("forgets a destination that no longer fits the source, and what arrived in it", async () => {
    await setup();
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "10");
    await quickUser().type(received(), "1");
    await pick("Desde", "Dólares (USD)");
    expect(destination()).toHaveTextContent("Seleccione una opción");
    await pick("Hacia", "Banco (ARS)");
    expect(received()).toHaveValue("");
  });
});

describe("changing tab", () => {
  it("keeps neither the destination nor the category of the tab left, and keeps the rest", async () => {
    const { sent } = await setup();
    await fillMove("Transferir", "Banco (ARS)", "Efectivo (ARS)", "100");
    await openTab("Convertir");
    expect(destination()).toHaveTextContent("Seleccione una opción");
    expect(radio("Cambio")).not.toBeChecked();
    expect(amountField()).toHaveValue("100");
    expect(panel().getByRole("button", { name: /Desde/ })).toHaveTextContent("Banco (ARS)");
    await openTab("Transferir");
    expect(destination()).toHaveTextContent("Seleccione una opción");
    expect(radio("Ahorro")).not.toBeChecked();
    await save();
    expect(panel().getByText("Elija la cuenta de destino.")).toBeInTheDocument();
    expect(panel().getByText("Elija una categoría.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
  });

  it("forgets what arrived in the destination left behind", async () => {
    await setup();
    await fillMove("Convertir", "Banco (ARS)", "Dólares (USD)", "10");
    await quickUser().type(received(), "99");
    await openTab("Gasto");
    await openTab("Convertir");
    await pick("Hacia", "Dólares (USD)");
    expect(received()).toHaveValue("");
    expect(rateLine()).not.toBeInTheDocument();
  });
});

describe("leaving an account below zero", () => {
  const belowZero = apiError("raw server text", {
    code: "UNPROCESSABLE_CONTENT",
    appCode: "BALANCE_BELOW_ZERO",
    belowZero: [{ accountId: EFECTIVO.accountId, name: "Efectivo", currency: "ARS", current: "250", resulting: "-750" }],
  });
  const question = () => screen.findByRole("dialog", { name: "El saldo quedaría en negativo" });
  const answer = async (name: "Cancelar" | "Registrar igual") => quickUser().click(within(await question()).getByRole("button", { name }));
  const answered = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  it("asks first, and on «Registrar igual» sends the same request, confirmed", async () => {
    const { sent, inputsOf } = await setup(answers(belowZero, SAVED));
    await fillExpense("1000");
    await save();
    expect(await question()).toHaveTextContent("Saldo resultante-750,00 ARS");
    later(30);
    await answer("Registrar igual");
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, second] = sent();
    expect(second).toEqual(first);
    expect(second).toMatchObject({ at: ON_THE_WALL, amount: "1000" });
    expect(inputsOf("wallet.record").map((input) => input.confirmed)).toEqual([false, true]);
  });

  it("keeps what was typed on «Cancelar», and sends what is then typed as a request of its own", async () => {
    const { sent, inputsOf } = await setup(answers(belowZero, SAVED));
    await fillExpense("1000");
    await save();
    await answer("Cancelar");
    await answered();
    expect(panel().queryByRole("alert")).not.toBeInTheDocument();
    expect(amountField()).toHaveValue("1000");
    expect(radio("Comida")).toBeChecked();
    later(30);
    await userEvent.clear(amountField());
    await userEvent.type(amountField(), "200");
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    expect(sent()[1]).toMatchObject({ amount: "200", at: "2026-12-23T16:00:00.000Z", idempotencyKey: sent()[0]!.idempotencyKey });
    expect(inputsOf("wallet.record").map((input) => input.confirmed)).toEqual([false, false]);
  });

  // Nothing was saved and the person gave the attempt up: keeping its instant would silently backdate a later save.
  it.each([
    ["«Cancelar»", () => answer("Cancelar")],
    // Within the dialog: a toast has a close button of the same name.
    ["the close button", async () => quickUser().click(within(await question()).getByRole("button", { name: "Cerrar" }))],
    ["Escape", () => quickUser().keyboard("{Escape}")],
  ])("dates anew what is saved unchanged after leaving the question with %s", async (_how, leave) => {
    const { sent, inputsOf } = await setup(answers(belowZero));
    await fillExpense("1000");
    await save();
    await question();
    await leave();
    await answered();
    later(30);
    await save();
    await question();
    const [first, second] = sent();
    expect(second).toEqual({ ...first, at: "2026-12-23T16:00:00.000Z" });
    expect(inputsOf("wallet.record").map((input) => input.confirmed)).toEqual([false, false]);
  });

  it("keeps the instant when the reply to the confirmation is lost, which may have saved it", async () => {
    const { sent } = await setup(answers(belowZero, lost(), SAVED));
    await fillExpense("1000");
    await save();
    await answer("Registrar igual");
    expect(await panel().findByRole("alert")).toHaveTextContent("No se pudo conectar");
    later(30);
    await save();
    await waitFor(() => expect(amountField()).toHaveValue(""));
    const [first, , third] = sent();
    expect(third).toEqual(first);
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
    ["Transferir", "Todavía no hay categorías de transferencias."],
    ["Convertir", "Todavía no hay categorías de conversiones."],
  ])("says there are none under %s and offers a new one", async (tab, text) => {
    await setup(categoryBook([]));
    await openTab(tab);
    expect(panel().getByText(text)).toBeInTheDocument();
    expect(panel().getByRole("button", { name: "+ Nueva" })).toBeInTheDocument();
    await save();
    expect(panel().getByText("Elija una categoría.")).toBeInTheDocument();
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

  it.each([
    ["Transferir", "TRANSFER"],
    ["Convertir", "CONVERSION"],
  ])("creates one under %s in that list, and chooses it", async (tab, type) => {
    const { inputsOf } = await setup(categoryBook());
    await openTab(tab);
    await addNew();
    await quickUser().type(dialog().getByLabelText("Nombre"), "Ahorro en dólares");
    await quickUser().click(dialog().getByRole("button", { name: "Guardar" }));
    await closed();
    expect(radio("Ahorro en dólares")).toBeChecked();
    expect(inputsOf("category.create")[0]).toMatchObject({ type });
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

  it("offers the transfer and the conversion lists before any account is chosen", async () => {
    await setup();
    await openTab("Transferir");
    expect(offeredCategories()).toEqual(["Ahorro"]);
    await openTab("Convertir");
    expect(offeredCategories()).toEqual(["Cambio"]);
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

  it("opens a transfer on its tab, with its destination and category", async () => {
    const transfer = movement({
      type: "TRANSFER",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, amount: "100", received: "", note: "" },
    });
    const { sent } = await setupEdit(transfer);
    await press("Editar este");
    expect(panel().getByRole("tab", { name: "Transferir" })).toHaveAttribute("aria-selected", "true");
    expect(destination()).toHaveTextContent("Efectivo (ARS)");
    expect(radio("Ahorro")).toBeChecked();
    await save();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ kind: "MOVE", toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, replaces: transfer.operationId });
    expect(sent()[0]).not.toHaveProperty("received");
  });

  it("opens a conversion on its tab, and keeps what arrived", async () => {
    const move = movement({
      type: "CONVERSION",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: DOLARES.accountId, categoryId: CAMBIO_ID, amount: "120000", received: "100.5", note: "" },
    });
    const { sent } = await setupEdit(move);
    await press("Editar este");
    expect(panel().getByRole("tab", { name: "Convertir" })).toHaveAttribute("aria-selected", "true");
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

  it("opens a conversion between two foreign currencies, and saves it", async () => {
    const move = movement({
      type: "CONVERSION",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: DOLARES.accountId, toAccountId: bitcoin.id, categoryId: CAMBIO_ID, amount: "1000", received: "0.0125", note: "" },
    });
    const view = await renderInLedger(
      <QuickEntryProvider>
        <Edit target={move} />
        <QuickEntry />
      </QuickEntryProvider>,
      { ...HANDLERS, ...withAccounts(bitcoin) },
      { currencies: CURRENCIES },
    );
    await panel().findByRole("tab", { name: "Gasto" });
    await press("Editar este");
    expect(destination()).toHaveTextContent("Bitcoin (BTC)");
    expect(received()).toHaveValue("0,0125");
    expect(rateLine()).toHaveTextContent("1 BTC = 80.000 USD");
    await save();
    await waitFor(() => expect(view.inputsOf("wallet.record")).toHaveLength(1));
    expect(view.inputsOf("wallet.record")[0]).toMatchObject({ movement: { toAccountId: bitcoin.id, amount: "1000", received: "0.0125", replaces: move.operationId } });
  });

  it("asks before an edit leaves an account below zero, and confirms it with its own date", async () => {
    const belowZero = apiError("raw server text", {
      code: "UNPROCESSABLE_CONTENT",
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: BANCO.accountId, name: "Banco", currency: "ARS", current: "960", resulting: "-40" }],
    });
    const { sent, inputsOf } = await setupEdit(EXPENSE, answers(belowZero, SAVED));
    await press("Editar este");
    await userEvent.clear(amountField());
    await userEvent.type(amountField(), "1250,5");
    await save();
    await quickUser().click(await screen.findByRole("button", { name: "Registrar igual" }));
    await waitFor(() => expect(screen.getByText("sin edición")).toBeInTheDocument());
    const [first, second] = sent();
    expect(second).toEqual(first);
    expect(second).toMatchObject({ replaces: EXPENSE.operationId, at: EXPENSE.effectiveAt, amount: "1250.5" });
    expect(inputsOf("wallet.record").map((input) => input.confirmed)).toEqual([false, true]);
  });

  it("says why an edited transfer cannot be saved from an account with nowhere to send it", async () => {
    const transfer = movement({
      type: "TRANSFER",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, amount: "100", received: "", note: "" },
    });
    const { sent, inputsOf } = await setupEdit(transfer);
    await press("Editar este");
    await pick("Desde", "Dólares (USD)");
    expect(panel().getByText("No tiene otra cuenta en USD para recibir la transferencia.")).toBeInTheDocument();
    await save();
    expect(await panel().findByText("Elija la cuenta de destino.")).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
    expect(inputsOf("category.assign")).toHaveLength(0);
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
    const RESERVA_ID = "00000000-0000-4000-8000-000000000996";
    const MORE: typeof CATEGORIES = [
      ...CATEGORIES,
      { id: HOGAR_ID, type: "EXPENSE", name: "Hogar", icon: "other", colour: "neutral", movements: 0 },
      { id: DIVISAS_ID, type: "CONVERSION", name: "Divisas", icon: "other", colour: "neutral", movements: 0 },
      { id: RESERVA_ID, type: "TRANSFER", name: "Reserva", icon: "other", colour: "neutral", movements: 0 },
    ];
    const TRANSFER = movement({
      type: "TRANSFER",
      direction: "MOVE",
      draft: { kind: "MOVE", accountId: BANCO.accountId, toAccountId: EFECTIVO.accountId, categoryId: AHORRO_ID, amount: "100", received: "", note: "" },
    });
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
        "a destination was picked on a visit to another tab",
        async () => {
          await openTab("Transferir");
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

    it("saves only the category of a transfer when nothing else changed", async () => {
      const { sent, inputsOf } = await relabelling(TRANSFER);
      await quickUser().click(radio("Reserva"));
      await save();
      await saved();
      expect(inputsOf("category.assign")).toEqual([{ ledgerId: LEDGER_A, operationId: TRANSFER.operationId, categoryId: RESERVA_ID }]);
      expect(sent()).toHaveLength(0);
    });

    it("records an edit of a conversion when what arrived changes too", async () => {
      const { sent, inputsOf } = await relabelling(conversion("100"));
      await retype(received(), "101");
      await quickUser().click(radio("Divisas"));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ received: "101", categoryId: DIVISAS_ID })]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("records an edit of a transfer when the destination changes too", async () => {
      const caja = account(122, { name: "Caja", kind: "ASSET", currency: "ARS", subtype: "CASH" });
      const { sent, inputsOf } = await relabelling(TRANSFER, withAccounts(caja));
      await pick("Hacia", "Caja (ARS)");
      await quickUser().click(radio("Reserva"));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ toAccountId: caja.id, categoryId: RESERVA_ID })]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("records a conversion when a transfer is moved to that tab", async () => {
      const { sent, inputsOf } = await relabelling(TRANSFER);
      await openTab("Convertir");
      await pick("Hacia", "Dólares (USD)");
      await quickUser().click(radio("Divisas"));
      await quickUser().type(received(), "1");
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ kind: "MOVE", toAccountId: DOLARES.accountId, categoryId: DIVISAS_ID, received: "1", replaces: TRANSFER.operationId })]);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("records a transfer when a conversion is moved to that tab", async () => {
      const target = conversion("100");
      const { sent, inputsOf } = await relabelling(target);
      await openTab("Transferir");
      await pick("Hacia", "Efectivo (ARS)");
      await quickUser().click(radio("Reserva"));
      await save();
      await saved();
      expect(sent()).toEqual([expect.objectContaining({ kind: "MOVE", toAccountId: EFECTIVO.accountId, categoryId: RESERVA_ID, replaces: target.operationId })]);
      expect(sent()[0]).not.toHaveProperty("received");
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
      const refusal = "Este movimiento está en un período bloqueado, así que su categoría no se puede cambiar. Para cambiarla, un propietario tiene que reabrir el período en Configuración.";
      const { sent } = await relabelling(EXPENSE, {
        "category.assign": () => {
          throw apiError(refusal, { code: "UNPROCESSABLE_CONTENT", appCode: "CATEGORY_LOCKED" });
        },
      });
      await userEvent.click(radio("Hogar"));
      await save();
      expect(await panel().findByRole("alert")).toHaveTextContent(refusal);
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
