import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOAST_API } from "@/components/ui/Toast/hooks";
import { SYSTEM_ACCOUNTS, account } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { BANCO, CATEGORIES, COMIDA_ID, DOLARES, EFECTIVO, SUELDO_ID, WALLET_ACCOUNTS, flow, movement, overview } from "@/lib/testing/wallet";
import type { TestWalletMovement } from "@/lib/testing/wallet";
import { HomeScreen } from ".";

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ userId: "user_1" }) }));

const MOVEMENTS = [
  movement({ editedAt: "2026-12-23T15:00:00.000Z" }),
  movement({ operationId: "in", type: "INCOME", description: "Sueldo de diciembre", direction: "IN", categoryName: "Sueldo", amount: "500", effectiveAt: "2026-12-05T09:30:00.000Z" }),
  movement({
    operationId: "move",
    type: "TRANSFER",
    description: "Movimiento entre cuentas",
    direction: "MOVE",
    accountName: "Banco",
    toAccountName: "Efectivo",
    categoryName: undefined,
    amount: "100",
    effectiveAt: "2026-12-04T12:00:00.000Z",
    draft: undefined,
  }),
];

const HANDLERS: ApiHandlers = {
  "wallet.overview": () => overview(),
  "wallet.movements": () => ({ items: MOVEMENTS, hasMore: false }),
  "account.list": () => WALLET_ACCOUNTS,
  "category.list": () => CATEGORIES,
};

const setup = (handlers: ApiHandlers = {}, ledger = {}) => renderInLedger(<HomeScreen />, { ...HANDLERS, ...handlers }, ledger);
const loaded = () => waitFor(() => expect(screen.queryByRole("status", { name: /^Cargando/ })).not.toBeInTheDocument());
const region = (name: string) => screen.getByRole("region", { name });

afterEach(() => vi.unstubAllEnvs());

describe("the home", () => {
  it("is titled Inicio, with a section for each thing it answers", async () => {
    await setup();
    await loaded();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Inicio");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Disponible", "Gasto por categoría", "Este mes", "Movimientos", "Nuevo movimiento"]);
  });

  it("asks each thing about the ledger of the page", async () => {
    const { inputsOf } = await setup();
    await loaded();
    expect(inputsOf("wallet.overview")).toEqual([{ ledgerId: LEDGER_A }]);
    expect(inputsOf("wallet.movements")).toEqual([{ ledgerId: LEDGER_A }]);
  });

  it("has no table and no accounting words", async () => {
    await setup();
    await loaded();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/débito|crédito|asiento|libro mayor/i);
  });

  it("reads again when it is opened again, so what was changed elsewhere shows", async () => {
    let amount = "1210";
    function Reopenable() {
      const [isOpen, setOpen] = useState(true);
      return (
        <>
          <button onClick={() => setOpen(!isOpen)}>Ir y volver</button>
          {isOpen && <HomeScreen />}
        </>
      );
    }
    await renderInLedger(<Reopenable />, { ...HANDLERS, "wallet.overview": () => overview({ available: [{ currency: "ARS", amount }] }) });
    await loaded();
    await userEvent.click(screen.getByRole("button", { name: "Ir y volver" }));
    amount = "77";
    await userEvent.click(screen.getByRole("button", { name: "Ir y volver" }));
    await waitFor(() => expect(region("Disponible")).toHaveTextContent("77,00 ARS"));
  });
});

describe("available money", () => {
  it("has a figure per currency, never summed and never incomplete", async () => {
    await setup();
    await loaded();
    expect(region("Disponible")).toHaveTextContent("1.210,00 ARS");
    expect(region("Disponible")).toHaveTextContent("US$ 90,00");
    expect(region("Disponible")).not.toHaveTextContent("1.300,00");
    expect(screen.queryByText("Incompleto")).not.toBeInTheDocument();
  });

  it("has a card per account with its balance in its own currency", async () => {
    await setup();
    await loaded();
    const cards = within(region("Disponible")).getAllByRole("listitem");
    expect(cards).toHaveLength(3);
    expect(within(region("Disponible")).getByRole("listitem", { name: "Banco" })).toHaveTextContent("960,00 ARS");
    expect(within(region("Disponible")).getByRole("listitem", { name: "Dólares" })).toHaveTextContent("US$ 90,00");
  });

  it("writes an overdrawn account with a minus sign", async () => {
    await setup({ "wallet.overview": () => overview({ accounts: [BANCO, { ...DOLARES, balance: "-5" }] }) });
    await loaded();
    expect(within(region("Disponible")).getByRole("listitem", { name: "Dólares" })).toHaveTextContent("\u2212US$ 5,00");
  });
});

describe("the order of the currencies", () => {
  it("is the server's, in the figures, the tiles and the cards", async () => {
    await setup({
      "wallet.overview": () =>
        overview({
          available: [
            { currency: "USD", amount: "90" },
            { currency: "ARS", amount: "1210" },
          ],
          accounts: [DOLARES, BANCO, EFECTIVO],
          flows: [flow("USD", "0", "20"), flow("ARS", "250", "500")],
        }),
    });
    await loaded();
    const figures = [...region("Disponible").querySelectorAll("p")].map((figure) => figure.textContent);
    expect(figures).toEqual(["US$ 90,00", "1.210,00 ARS"]);
    const cards = within(region("Disponible")).getAllByRole("listitem");
    expect(cards.map((card) => card.firstElementChild!.textContent)).toEqual(["Dólares", "Banco", "Efectivo"]);
    const spent = within(region("Este mes")).getAllByText(/Gastos/).map((name) => name.closest("div")!.textContent);
    expect(spent).toEqual(["GastosUS$ 0,00", "Gastos250,00 ARS"]);
  });
});

describe("spending by category", () => {
  it("lists each category with its amount and share beside a chart that is only decoration", async () => {
    await setup();
    await loaded();
    const food = within(region("Gasto por categoría")).getByRole("listitem", { name: /Comida/ });
    expect(food).toHaveTextContent("100%");
    expect(food).toHaveTextContent("250,00 ARS");
    expect(region("Gasto por categoría").querySelector("svg circle")!.closest("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("draws a category as its label says, in the chart and in both lists", async () => {
    const category = { categoryId: "super", name: "Comida", icon: "health", colour: "sky", amount: "250", percent: 100 } as const;
    await setup({
      "wallet.overview": () => overview({ spending: [{ currency: "ARS", total: "250", categories: [category] }] }),
      "wallet.movements": () => ({ items: [movement({ categoryIcon: category.icon, categoryColour: category.colour })], hasMore: false }),
    });
    await loaded();
    const badge = (name: string) => within(region(name)).getByRole("listitem").querySelector("[aria-hidden]");
    expect(badge("Gasto por categoría")).toHaveClass("text-sky-600");
    expect(badge("Movimientos")).toHaveClass("text-sky-600");
    expect(region("Gasto por categoría").querySelectorAll("svg circle")[1]).toHaveClass("stroke-sky-500");
  });

  it("keeps each currency's spending apart, and leaves out a currency with none", async () => {
    await setup({
      "wallet.overview": () =>
        overview({
          spending: [
            { currency: "ARS", total: "0", categories: [] },
            { currency: "USD", total: "10", categories: [{ categoryId: "ocio", name: "Ocio", icon: "leisure", colour: "pink", amount: "10", percent: 100 }] },
          ],
        }),
    });
    await loaded();
    expect(region("Gasto por categoría")).toHaveTextContent("US$ 10,00");
    expect(region("Gasto por categoría")).not.toHaveTextContent("ARS");
    expect(within(region("Gasto por categoría")).getByRole("listitem", { name: /Ocio/ })).toHaveTextContent("100%");
  });

  it("shows a category that ended below zero with its sign and no share, drawing no arc for it", async () => {
    const food = { categoryId: "food", name: "Comida", icon: "food", colour: "orange", amount: "-600" } as const;
    await setup({ "wallet.overview": () => overview({ spending: [{ currency: "ARS", total: "-600", categories: [food] }] }) });
    await loaded();
    const row = within(region("Gasto por categoría")).getByRole("listitem", { name: /Comida/ });
    expect(row).toHaveTextContent("\u2212600,00 ARS");
    expect(row).not.toHaveTextContent("%");
    expect(row.querySelector(".chip")).toBeNull();
    expect(region("Gasto por categoría").querySelectorAll("svg circle")[1]).toHaveAttribute("stroke-dasharray", "0 100");
  });

  it("says when nothing was spent this month", async () => {
    await setup({ "wallet.overview": () => overview({ spending: [{ currency: "ARS", total: "0", categories: [] }] }) });
    await loaded();
    expect(region("Gasto por categoría")).toHaveTextContent("Todavía no hay gastos este mes.");
  });
});

describe("this month", () => {
  it("shows what was spent and earned, each with the trend of six months", async () => {
    await setup();
    await loaded();
    const spent = within(region("Este mes")).getByText(/Gastos/).closest("div")!;
    const earned = within(region("Este mes")).getByText(/Ingresos/).closest("div")!;
    expect(spent).toHaveTextContent("250,00 ARS");
    expect(earned).toHaveTextContent("500,00 ARS");
    for (const tile of [spent, earned]) {
      expect(tile.querySelector("polyline")!.getAttribute("points")!.split(" ")).toHaveLength(6);
      expect(tile.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("shows a month below zero with its sign, its trend at the bottom", async () => {
    await setup({ "wallet.overview": () => overview({ flows: [flow("ARS", "-600", "0")] }) });
    await loaded();
    const spent = within(region("Este mes")).getByText(/Gastos/).closest("div")!;
    expect(spent).toHaveTextContent("\u2212600,00 ARS");
    const heights = spent.querySelector("polyline")!.getAttribute("points")!.split(" ").map((point) => point.split(",")[1]);
    expect(new Set(heights).size).toBe(1);
  });

  it("has tiles for each currency, whether or not this month's spending has it", async () => {
    await setup({ "wallet.overview": () => overview({ flows: [flow("ARS", "250", "500"), flow("USD", "0", "20")] }) });
    await loaded();
    const tiles = (label: RegExp) => within(region("Este mes")).getAllByText(label).map((name) => name.closest("div")!.textContent);
    expect(tiles(/Gastos/)).toEqual(["Gastos250,00 ARS", "GastosUS$ 0,00"]);
    expect(tiles(/Ingresos/)).toEqual(["Ingresos500,00 ARS", "IngresosUS$ 20,00"]);
  });
});

describe("recent movements", () => {
  const rows = () => within(region("Movimientos")).getAllByRole("listitem");

  it("signs money that left and money that entered, and not a move between own accounts", async () => {
    await setup();
    await loaded();
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toHaveTextContent("\u2212250,00 ARS");
    expect(rows()[1]).toHaveTextContent("+500,00 ARS");
    expect(rows()[2]).toHaveTextContent("100,00 ARS");
    expect(rows()[2]).not.toHaveTextContent(/[+\u2212]/);
  });

  it("says in plain words what, in which category and account, and when", async () => {
    await setup();
    await loaded();
    for (const text of ["Supermercado", "Comida", "Banco", "22 dic 2026, 18:00"]) expect(rows()[0]).toHaveTextContent(text);
    expect(rows()[2]).toHaveTextContent("Banco → Efectivo");
  });

  it.each([
    ["beside the accounts when the title is a note", "Para las vacaciones", "Ahorro · Banco → Efectivo"],
    ["only as the title of one without a note", "Ahorro", "Banco → Efectivo"],
  ])("names the category of a move between accounts %s", async (_case, description, place) => {
    const move = movement({ type: "TRANSFER", description, direction: "MOVE", toAccountName: "Efectivo", categoryName: "Ahorro", amount: "100", draft: undefined });
    await setup({ "wallet.movements": () => ({ items: [move], hasMore: false }) });
    await loaded();
    expect(within(rows()[0]!).getByText(description, { selector: "p" })).toBeInTheDocument();
    expect(within(rows()[0]!).getByText(place, { selector: "p" })).toBeInTheDocument();
  });

  it("says what arrived when money changed currency", async () => {
    await setup({
      "wallet.movements": () => ({
        items: [movement({ type: "CONVERSION", direction: "MOVE", toAccountName: "Dólares", categoryName: undefined, amount: "125000", received: { currency: "USD", amount: "100" }, draft: undefined })],
        hasMore: false,
      }),
    });
    await loaded();
    expect(rows()[0]).toHaveTextContent("125.000,00 ARS");
    expect(rows()[0]).toHaveTextContent("Se recibió US$ 100,00");
  });

  it("marks an edited movement, and only that one, with when it was last modified", async () => {
    await setup();
    await loaded();
    expect(rows()[0]).toHaveTextContent("Editado 23 dic 2026");
    expect(rows()[1]).not.toHaveTextContent("Editado");
    expect(rows()[2]).not.toHaveTextContent("Editado");
  });

  it("shows the date of a movement as written, and when it was edited on the user's clock", async () => {
    vi.stubEnv("TZ", "America/Argentina/Buenos_Aires");
    const at = "2026-12-23T02:00:00.000Z";
    await setup({ "wallet.movements": () => ({ items: [movement({ effectiveAt: at, editedAt: at })], hasMore: false }) });
    await loaded();
    expect(rows()[0]).toHaveTextContent("23 dic 2026, 02:00");
    expect(rows()[0]).toHaveTextContent("Editado 22 dic 2026, 23:00");
  });

  it("says when there are none", async () => {
    await setup({ "wallet.movements": () => ({ items: [], hasMore: false }) });
    await loaded();
    expect(region("Movimientos")).toHaveTextContent("Todavía no hay movimientos.");
    expect(within(region("Movimientos")).queryByRole("listitem")).not.toBeInTheDocument();
  });
});

describe("loading and failing", () => {
  it("announces what is loading", async () => {
    await setup({ "wallet.overview": () => new Promise(() => {}), "wallet.movements": () => new Promise(() => {}) });
    for (const name of ["Cargando lo disponible", "Cargando el gasto por categoría", "Cargando el resumen del mes", "Cargando los movimientos"]) {
      expect(screen.getByRole("status", { name })).toBeInTheDocument();
    }
  });

  it("says what failed in its own section, keeps the rest and offers to try again", async () => {
    let isDown = true;
    await setup({
      "wallet.movements": () => {
        if (isDown) throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
        return { items: MOVEMENTS, hasMore: false };
      },
    });
    await loaded();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar los movimientos");
    expect(region("Disponible")).toHaveTextContent("1.210,00 ARS");
    isDown = false;
    await userEvent.click(within(region("Movimientos")).getByRole("button", { name: "Reintentar" }));
    await waitFor(() => expect(region("Movimientos")).toHaveTextContent("Supermercado"));
  });
});

describe("a wallet with no money accounts", () => {
  const EMPTY: ApiHandlers = {
    "wallet.overview": () => overview({ accounts: [], available: [{ currency: "ARS", amount: "0" }] }),
    "wallet.movements": () => ({ items: [], hasMore: false }),
    "account.list": () => SYSTEM_ACCOUNTS,
  };
  const steps = async () => within(await screen.findByRole("list", { name: "Primeros pasos" })).getAllByRole("listitem");

  it("shows the first steps in order, instead of the board", async () => {
    const { inputsOf } = await setup(EMPTY);
    const [first, second, ...rest] = await steps();
    expect(rest).toHaveLength(0);
    // They are read down the page, which scrolls as any other.
    expect(document.querySelector("[class*='contain:size']")).toBeNull();
    expect(within(first!).getByRole("link", { name: "Cree sus cuentas" })).toHaveAttribute("href", `/l/${LEDGER_A}/accounts`);
    expect(within(second!).getByRole("link", { name: "Registre un saldo inicial" })).toHaveAttribute("href", `/l/${LEDGER_A}/operations/new`);
    // No step, and nothing asked, about exchange rates.
    expect(screen.queryByRole("link", { name: /tipo de cambio/ })).not.toBeInTheDocument();
    expect(inputsOf("rate.list")).toHaveLength(0);
    expect(screen.queryByText("Hecho")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Disponible" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restablecer" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Inicio");
  });

  it("marks what is already done", async () => {
    const card = account(40, { name: "Card", kind: "LIABILITY", currency: "ARS" });
    await setup({ ...EMPTY, "account.list": () => [...SYSTEM_ACCOUNTS, card] });
    const [first, second] = await steps();
    // In a neutral colour: on the home, colour only tells categories apart and marks income.
    expect((await within(first!).findByText("Hecho")).closest(".chip")).toHaveClass("chip--default");
    expect(within(second!).queryByText("Hecho")).not.toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("gives %s no steps to follow", async (_who, ledger) => {
    await setup(EMPTY, ledger);
    expect(await screen.findByText("Todavía no se registró nada")).toBeInTheDocument();
    expect(screen.getByText("Los saldos y los movimientos aparecen aquí con la primera operación.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Primeros pasos" })).not.toBeInTheDocument();
  });
});

const dialog = () => screen.getByRole("dialog");
const panel = () => within(screen.getByRole("region", { name: /^(Nuevo|Editar) movimiento$/ }));
const amountField = () => panel().getByRole("textbox", { name: /^Importe/ });
const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => userEvent.click(button(name));
const sentIn = (inputs: Record<string, unknown>[]) => inputs.map((input) => input.movement as Record<string, unknown>);

describe("an opening balance", () => {
  const PESOS = { ...EFECTIVO, hasMovements: false };
  const SAVED = { operationId: "new", replayed: false, warnings: [] };
  const HANDLING: ApiHandlers = { "wallet.overview": () => overview({ accounts: [BANCO, PESOS, DOLARES] }), "wallet.record": () => SAVED };

  const card = (name: string) => within(within(region("Disponible")).getByRole("listitem", { name }));
  const open = (name: string) => userEvent.click(card(name).getByRole("button", { name: "Saldo inicial" }));
  const field = (name: string) => within(dialog()).getByRole("textbox", { name });
  const save = () => userEvent.click(within(dialog()).getByRole("button", { name: "Guardar" }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  it("is offered only to an account with no movements", async () => {
    await setup(HANDLING);
    await loaded();
    expect(card("Dólares").getByRole("button", { name: "Saldo inicial" })).toBeInTheDocument();
    expect(card("Efectivo").getByRole("button", { name: "Saldo inicial" })).toBeInTheDocument();
    expect(card("Banco").queryByRole("button")).not.toBeInTheDocument();
  });

  it("of dollars asks only the amount, and sends only that", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    await open("Dólares");
    expect(within(dialog()).getByRole("heading")).toHaveTextContent("Saldo inicial de Dólares");
    expect(within(dialog()).getAllByRole("textbox")).toEqual([field("Importe (USD)")]);
    await userEvent.type(field("Importe (USD)"), "100");
    await save();
    await closed();
    expect(sentIn(inputsOf("wallet.record"))).toEqual([{ kind: "OPENING", accountId: DOLARES.accountId, amount: "100", idempotencyKey: expect.stringMatching(/.{36}/) }]);
    expect(inputsOf("wallet.record")[0]).toMatchObject({ ledgerId: LEDGER_A });
    await waitFor(() => expect(inputsOf("wallet.overview").length).toBeGreaterThan(1));
  });

  it("reads pesos as they are written", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    await open("Efectivo");
    await userEvent.type(field("Importe (ARS)"), "1.250,50");
    await save();
    await closed();
    expect(sentIn(inputsOf("wallet.record"))).toEqual([{ kind: "OPENING", accountId: EFECTIVO.accountId, amount: "1250.50", idempotencyKey: expect.any(String) }]);
  });

  it("says when the account already has movements, and the offer goes away", async () => {
    let hasMovements = false;
    const { inputsOf } = await setup({
      "wallet.overview": () => overview({ accounts: [BANCO, { ...PESOS, hasMovements }, DOLARES] }),
      "wallet.record": () => {
        hasMovements = true;
        throw apiError("raw server text", { code: "UNPROCESSABLE_CONTENT", appCode: "ACCOUNT_HAS_MOVEMENTS" });
      },
    });
    await loaded();
    await open("Efectivo");
    await userEvent.type(field("Importe (ARS)"), "10");
    await save();
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(
      "La cuenta ya tiene movimientos, así que no se puede cargar un saldo inicial. Para corregir el saldo, registre un ajuste desde «Movimientos».",
    );
    await waitFor(() => expect(inputsOf("wallet.overview").length).toBeGreaterThan(1));
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cerrar" }));
    await closed();
    expect(card("Efectivo").queryByRole("button")).not.toBeInTheDocument();
  });

  it("is not sent without a positive amount", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    await open("Dólares");
    await save();
    expect(within(dialog()).getByText("Ingrese un importe.")).toBeInTheDocument();
    expect(inputsOf("wallet.record")).toHaveLength(0);
  });

  it("stays open with what was typed when it fails, and a retry is the same request", async () => {
    let isDown = true;
    const { inputsOf } = await setup({
      ...HANDLING,
      "wallet.record": () => {
        if (isDown) throw new Error("Failed to fetch");
        return SAVED;
      },
    });
    await loaded();
    await open("Efectivo");
    await userEvent.type(field("Importe (ARS)"), "10");
    await save();
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("No se pudo conectar");
    expect(field("Importe (ARS)")).toHaveValue("10");
    isDown = false;
    await save();
    await closed();
    const [first, second] = sentIn(inputsOf("wallet.record"));
    expect(second).toEqual(first);
  });
});

describe("editing a movement from the home", () => {
  const SAVED = { operationId: "new", replayed: false, warnings: [] };
  const HANDLING: ApiHandlers = { "wallet.record": () => SAVED };
  const supermarket = movement({ draft: { kind: "EXPENSE", accountId: BANCO.accountId, categoryId: COMIDA_ID, amount: "250", note: "Supermercado" } });

  it("fills the panel, and saving replaces it with its own date", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    await press("Editar Supermercado");
    expect(screen.getByRole("region", { name: "Editar movimiento" })).toBeInTheDocument();
    expect(panel().getByRole("tab", { name: "Gasto" })).toHaveAttribute("aria-selected", "true");
    expect(amountField()).toHaveValue("250");
    expect(panel().getByLabelText("Nota (opcional)")).toHaveValue("Supermercado");
    await userEvent.clear(amountField());
    await userEvent.type(amountField(), "300");
    await userEvent.click(panel().getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Nuevo movimiento" })).toBeInTheDocument());
    expect(sentIn(inputsOf("wallet.record"))[0]).toMatchObject({ replaces: supermarket.operationId, amount: "300", at: supermarket.effectiveAt });
    expect(panel().queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();
  });

  it("is left with Cancelar, which empties the panel so the next save replaces nothing", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    expect(panel().queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();
    await press("Editar Supermercado");
    await userEvent.click(panel().getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("region", { name: "Nuevo movimiento" })).toBeInTheDocument();
    expect(amountField()).toHaveValue("");
    await userEvent.click(panel().getByRole("button", { name: /Pagado con/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Efectivo (ARS)" }));
    await userEvent.click(panel().getByRole("radio", { name: "Comida" }));
    await userEvent.type(amountField(), "10");
    await userEvent.click(panel().getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(inputsOf("wallet.record")).toHaveLength(1));
    expect(sentIn(inputsOf("wallet.record"))[0]).not.toHaveProperty("replaces");
  });

  it("is not offered for a movement the panel cannot hold", async () => {
    await setup();
    await loaded();
    expect(screen.queryByRole("button", { name: "Editar Movimiento entre cuentas" })).not.toBeInTheDocument();
    expect(button("Anular Movimiento entre cuentas")).toBeInTheDocument();
  });

  it("cannot be started, cancelled or turned into an annulment while a save is in flight", async () => {
    await setup({ "wallet.record": () => new Promise(() => {}) });
    await loaded();
    await press("Editar Supermercado");
    await userEvent.click(panel().getByRole("button", { name: "Guardar" }));
    for (const name of ["Editar Supermercado", "Anular Supermercado", "Editar Sueldo de diciembre", "Cancelar"]) expect(button(name)).toBeDisabled();
  });
});

describe("starting an edit", () => {
  const panelRegion = () => screen.getByRole("region", { name: "Editar movimiento" });
  const scrolled = () => vi.spyOn(Element.prototype, "scrollIntoView");

  afterEach(() => vi.restoreAllMocks());

  it("brings the panel into view and puts the focus on the amount", async () => {
    await setup();
    await loaded();
    const scroll = scrolled();
    await press("Editar Supermercado");
    expect(amountField()).toHaveFocus();
    expect(scroll.mock.contexts).toContain(panelRegion());
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("does so from the keyboard too, on another tab, saving nothing", async () => {
    const salary = movement({ operationId: "in", description: "Sueldo", direction: "IN", amount: "500", draft: { kind: "INCOME", accountId: BANCO.accountId, categoryId: SUELDO_ID, amount: "500", note: "" } });
    const { inputsOf } = await setup({ "wallet.movements": () => ({ items: [salary], hasMore: false }) });
    await loaded();
    button("Editar Sueldo").focus();
    await userEvent.keyboard("{Enter}");
    expect(panel().getByRole("tab", { name: "Ingreso" })).toHaveAttribute("aria-selected", "true");
    expect(amountField()).toHaveFocus();
    expect(inputsOf("wallet.record")).toHaveLength(0);
  });

  it("does so again for the movement already being edited", async () => {
    await setup();
    await loaded();
    await press("Editar Supermercado");
    const scroll = scrolled();
    await press("Editar Supermercado");
    expect(amountField()).toHaveFocus();
    expect(scroll.mock.contexts).toContain(panelRegion());
  });

  it("leaves the focus alone when the tab is changed during the edit", async () => {
    await setup();
    await loaded();
    await press("Editar Supermercado");
    await userEvent.click(panel().getByRole("tab", { name: "Ingreso" }));
    expect(panel().getByRole("tab", { name: "Ingreso" })).toHaveFocus();
  });
});

describe("annulling a movement", () => {
  const REMOVED = { reversalOperationId: "reversal", replayed: false };
  const LOCKED_WARNING = "Esa fecha está en un período bloqueado: la anulación quedará con la fecha de hoy.";
  const food = (over: Partial<TestWalletMovement> = {}) => movement({ description: "Comida", ...over });
  const listing = (...items: TestWalletMovement[]): ApiHandlers => ({ "wallet.movements": () => ({ items, hasMore: false }), "wallet.remove": () => REMOVED });
  const confirm = () => userEvent.click(within(dialog()).getByRole("button", { name: "Anular movimiento" }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  it("asks first, then annuls it", async () => {
    const { inputsOf } = await setup(listing(food()));
    await loaded();
    await press("Anular Comida");
    expect(within(dialog()).getByRole("heading")).toHaveTextContent("Anular Comida");
    expect(inputsOf("wallet.remove")).toHaveLength(0);
    await confirm();
    await closed();
    expect(inputsOf("wallet.remove")).toEqual([{ ledgerId: LEDGER_A, operationId: food().operationId, idempotencyKey: expect.stringMatching(/.{36}/), confirmed: false }]);
    await waitFor(() => expect(inputsOf("wallet.movements").length).toBeGreaterThan(1));
  });

  it("warns of nothing when the movement can be entered again with its date", async () => {
    await setup(listing(food()));
    await loaded();
    await press("Anular Comida");
    expect(within(dialog()).queryByText(LOCKED_WARNING)).not.toBeInTheDocument();
  });

  it.each([
    ["a peso movement", {}],
    ["a dollar movement", { currency: "USD" }],
    ["pesos changed into dollars", { direction: "MOVE" as const, received: { currency: "USD", amount: "10" } }],
  ])("says that %s loses its date only because it is locked", async (_what, over) => {
    await setup(listing(food({ keepsDate: false, ...over })));
    await loaded();
    await press("Anular Comida");
    expect(within(dialog()).getByText(LOCKED_WARNING)).toBeInTheDocument();
    expect(within(dialog()).queryByText(/en dólares/)).not.toBeInTheDocument();
  });

  it("stays open when it fails, and a retry is the same request", async () => {
    let isDown = true;
    const { inputsOf } = await setup({
      ...listing(food()),
      "wallet.remove": () => {
        if (isDown) throw new Error("Failed to fetch");
        return REMOVED;
      },
    });
    await loaded();
    await press("Anular Comida");
    await confirm();
    expect(await within(dialog()).findByText(/No se pudo conectar/)).toBeInTheDocument();
    isDown = false;
    await confirm();
    await closed();
    const [first, second] = inputsOf("wallet.remove");
    expect(second).toEqual(first);
  });

  it("takes the panel out of the edit of that movement", async () => {
    await setup(listing(food()));
    await loaded();
    await press("Editar Comida");
    await press("Anular Comida");
    await confirm();
    await closed();
    expect(screen.getByRole("region", { name: "Nuevo movimiento" })).toBeInTheDocument();
    expect(amountField()).toHaveValue("");
  });

  it("leaves the edit of another movement alone", async () => {
    await setup(listing(food(), movement({ operationId: "other", description: "Kiosco" })));
    await loaded();
    await press("Editar Kiosco");
    await press("Anular Comida");
    await confirm();
    await closed();
    expect(screen.getByRole("region", { name: "Editar movimiento" })).toBeInTheDocument();
    expect(amountField()).toHaveValue("250");
  });

  it("takes the panel out of an edit started after the dialog of a slow annulment was closed", async () => {
    let reply: (value: unknown) => void = () => {};
    await setup({ ...listing(food()), "wallet.remove": () => new Promise((resolve) => (reply = resolve)) });
    await loaded();
    await press("Anular Comida");
    await confirm();
    // Within the dialog: the toasts of earlier tests have a "Cerrar" of their own.
    await userEvent.click(within(dialog()).getByRole("button", { name: "Cerrar" }));
    await closed();
    await press("Editar Comida");
    reply(REMOVED);
    await waitFor(() => expect(screen.getByRole("region", { name: "Nuevo movimiento" })).toBeInTheDocument());
  });
});

describe("annulling an income that was already spent", () => {
  const salary = movement({ operationId: "in", type: "INCOME", description: "Sueldo", direction: "IN", amount: "1000" });
  const refusal = apiError("raw server text", {
    code: "UNPROCESSABLE_CONTENT",
    appCode: "BALANCE_BELOW_ZERO",
    belowZero: [{ accountId: BANCO.accountId, name: "Banco", currency: "ARS", current: "200", resulting: "-800" }],
  });
  const HANDLING: ApiHandlers = {
    "wallet.movements": () => ({ items: [salary], hasMore: false }),
    "wallet.remove": (input: { confirmed?: boolean }) => {
      if (input.confirmed !== true) throw refusal;
      return { reversalOperationId: "reversal", replayed: false };
    },
  };
  // By name: the question opens over the dialog that asked for the annulment.
  const annulment = () => screen.queryByRole("dialog", { name: "Anular Sueldo" });
  const question = () => screen.findByRole("dialog", { name: "El saldo quedaría en negativo" });
  const answered = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "El saldo quedaría en negativo" })).not.toBeInTheDocument());

  async function annul() {
    await press("Anular Sueldo");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Anular movimiento" }));
  }

  it("asks with the balance now and after, and on «Registrar igual» annuls it with the same request, confirmed", async () => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    const success = vi.spyOn(TOAST_API, "success");
    await annul();
    expect(await question()).toHaveTextContent(/Saldo actual200,00 ARSSaldo resultante-800,00 ARS/);
    expect(success).not.toHaveBeenCalled();
    await userEvent.click(within(await question()).getByRole("button", { name: "Registrar igual" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [first, second] = inputsOf("wallet.remove");
    expect(first).toMatchObject({ operationId: "in", confirmed: false });
    expect(second).toEqual({ ...first, confirmed: true });
    expect(success).toHaveBeenCalledExactlyOnceWith("Movimiento anulado");
    success.mockRestore();
  });

  it.each([
    ["«Cancelar»", async () => userEvent.click(within(await question()).getByRole("button", { name: "Cancelar" }))],
    ["Escape", () => userEvent.keyboard("{Escape}")],
  ])("annuls nothing on %s, and asks again the next time", async (_way, dismiss) => {
    const { inputsOf } = await setup(HANDLING);
    await loaded();
    await annul();
    await question();
    await dismiss();
    await answered();
    expect(annulment()).toBeInTheDocument();
    expect(within(annulment()!).queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(within(annulment()!).getByRole("button", { name: "Anular movimiento" }));
    await question();
    expect(inputsOf("wallet.remove").map((input) => input.confirmed)).toEqual([false, false]);
  });
});

describe("a ledger that can only be read, on the home", () => {
  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("offers %s no way to change anything", async (_who, ledger) => {
    await setup({ "wallet.overview": () => overview() }, ledger);
    await loaded();
    expect(screen.queryByRole("button", { name: /^(Saldo inicial|Editar|Anular)/ })).not.toBeInTheDocument();
  });
});

describe("saying it was done", () => {
  const SAVED = { operationId: "new", replayed: false, warnings: [] };
  const DUPLICATE = { ...SAVED, warnings: [{ operationId: "other", reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }] };
  // The toasts of earlier tests share one region, so what is checked is what was asked of the toast.
  const toasted = () => vi.spyOn(TOAST_API, "success");

  afterEach(() => vi.restoreAllMocks());

  async function fillExpense() {
    await userEvent.click(panel().getByRole("button", { name: /Pagado con/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Efectivo (ARS)" }));
    await userEvent.click(panel().getByRole("radio", { name: "Comida" }));
    await userEvent.type(amountField(), "10");
  }
  const save = () => userEvent.click(panel().getByRole("button", { name: "Guardar" }));

  it("says a new movement was saved, and nothing when it was refused", async () => {
    let isRefused = true;
    await setup({
      "wallet.record": () => {
        if (isRefused) throw apiError("raw server text", { code: "UNPROCESSABLE_CONTENT", appCode: "ACCOUNT_CLOSED" });
        return SAVED;
      },
    });
    await loaded();
    const success = toasted();
    await fillExpense();
    await save();
    await panel().findByRole("alert");
    expect(success).not.toHaveBeenCalled();
    isRefused = false;
    await save();
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("Movimiento guardado"));
  });

  it("says the changes were saved after an edit", async () => {
    await setup({ "wallet.record": () => SAVED });
    await loaded();
    const success = toasted();
    await press("Editar Supermercado");
    await save();
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("Cambios guardados"));
  });

  it("says a movement was annulled", async () => {
    await setup({ "wallet.remove": () => ({ reversalOperationId: "reversal", replayed: false }) });
    await loaded();
    const success = toasted();
    await press("Anular Supermercado");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Anular movimiento" }));
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("Movimiento anulado"));
  });

  it("says an opening balance was saved", async () => {
    await setup({ "wallet.overview": () => overview({ accounts: [{ ...EFECTIVO, hasMovements: false }] }), "wallet.record": () => SAVED });
    await loaded();
    const success = toasted();
    await press("Saldo inicial");
    await userEvent.type(within(dialog()).getByRole("textbox", { name: "Importe (ARS)" }), "10");
    await userEvent.click(within(dialog()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(success).toHaveBeenCalledExactlyOnceWith("Saldo inicial guardado"));
  });

  it("warns that what was saved may be a duplicate, until the next save", async () => {
    let answer = DUPLICATE;
    await setup({ "wallet.record": () => answer });
    await loaded();
    expect(panel().queryByText("Puede que sea un duplicado")).not.toBeInTheDocument();
    await fillExpense();
    await save();
    expect(await panel().findByText("Puede que sea un duplicado")).toBeInTheDocument();
    expect(panel().getByRole("link", { name: "Abrir Movimientos" })).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
    answer = SAVED;
    await fillExpense();
    await save();
    await waitFor(() => expect(panel().queryByText("Puede que sea un duplicado")).not.toBeInTheDocument());
  });
});

describe("a narrow laptop window", () => {
  it("lets a movement's title take two lines rather than cutting it", async () => {
    await setup();
    await loaded();
    const title = within(region("Movimientos")).getByText("Supermercado", { selector: "p" });
    expect(title).toHaveClass("line-clamp-2", "break-words");
    expect(title).not.toHaveClass("truncate");
  });

  it("puts a movement's actions on a row of their own, under its figures", async () => {
    await setup();
    await loaded();
    const row = within(region("Movimientos")).getAllByRole("listitem")[0]!;
    const actions = within(row).getByRole("button", { name: "Editar Supermercado" }).closest("div")!;
    expect(actions.parentElement).toBe(row);
    expect(row.lastElementChild).toBe(actions);
    expect(actions).toHaveClass("w-full");
    expect(row).toHaveClass("flex-wrap");
  });
});

// jsdom lays nothing out: these pin what makes a browser fill the window with the home.
describe("the home on a wide window", () => {
  const columns = () => [...document.querySelectorAll("[data-column]")];
  const open = async () => {
    await setup();
    await loaded();
  };

  it("takes the height left in the window, however much it holds", async () => {
    await open();
    const board = columns()[0]!.parentElement!;
    expect(board.parentElement).toHaveClass("lg:flex-1", "lg:[contain:size]");
    expect(board).toHaveClass("lg:min-h-0", "lg:flex-1", "lg:items-stretch", "lg:grid-rows-[minmax(0,1fr)]");
  });

  it("scrolls each column on its own", async () => {
    await open();
    expect(columns()).toHaveLength(3);
    for (const column of columns()) expect(column).toHaveClass("lg:min-h-0", "lg:overflow-y-auto");
  });

  it("stretches the cards over a column's spare height, and never shrinks them", async () => {
    await open();
    const cards = [...document.querySelectorAll("[data-section]")];
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card).toHaveClass("flex", "flex-col", "lg:flex-[1_0_auto]");
      expect(card.firstElementChild).toHaveClass("grow");
    }
  });
});

describe("more movements than the home shows", () => {
  const all = () => within(region("Movimientos")).queryByRole("link", { name: "Ver todos" });

  it("links to the screen that has them all", async () => {
    await setup({ "wallet.movements": () => ({ items: MOVEMENTS, hasMore: true }) });
    await loaded();
    expect(all()).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
  });

  it("has no link when they are all shown", async () => {
    await setup();
    await loaded();
    expect(all()).not.toBeInTheDocument();
  });
});
