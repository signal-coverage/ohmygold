import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, CASH_ARS, EARNINGS, SPENDING, SYSTEM_ACCOUNTS, account } from "@/lib/testing/accounts";
import { CATEGORIES, EXCHANGE, GROCERIES, PAY, SAVING } from "@/lib/testing/categories";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf, quickUser, typeDate, typeTime } from "@/lib/testing/user";
import { NewOperationScreen } from ".";

const POSTED = { operationId: "op", entryId: "e", seq: 1, replayed: false, warnings: [] };
const LEDGER = {
  currencies: [
    { code: "ARS", kind: "FIAT" as const, scale: 2 },
    { code: "USD", kind: "FIAT" as const, scale: 2 },
    { code: "EUR", kind: "FIAT" as const, scale: 2 },
  ],
};

async function setup(tab: string, post: ApiHandlers[string] = () => POSTED, ledger = {}, books: ApiHandlers = {}) {
  const handlers = { "account.list": () => ACCOUNTS, "category.list": () => CATEGORIES, "operation.post": post, ...books };
  const view = await renderInLedger(<NewOperationScreen />, handlers, { ...LEDGER, ...ledger });
  await userEvent.click(await screen.findByRole("tab", { name: tab }));
  return { ...view, commands: () => view.inputsOf("operation.post").map((input) => input.command as Record<string, unknown>) };
}
const type = (label: string, text: string) => quickUser().type(screen.getByLabelText(label), text);
const record = () => quickUser().click(screen.getByRole("button", { name: "Registrar operación" }));

async function fillDollarExpense() {
  await choose("Pagado desde", "Dollars (USD)");
  await choose("Categoría", "Groceries");
  await type("Importe (USD)", "10");
  await type("Nota (opcional)", "Lunch");
}

describe("NewOperationScreen", () => {
  it("records an income", async () => {
    const { commands, inputsOf } = await setup("Ingreso");
    await choose("Recibido en", "Bank (ARS)");
    await choose("Categoría", "Pay");
    await type("Importe (ARS)", "1000,50");
    await type("Nota (opcional)", "December salary");
    await record();
    expect(await screen.findByText("Operación registrada")).toBeInTheDocument();
    expect(screen.getByText("Una vez registrada, una operación no se edita: se anula o se corrige desde Movimientos.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir Movimientos" })).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
    expect(inputsOf("operation.post")[0]).toMatchObject({ ledgerId: LEDGER_A, categoryId: PAY.id });
    expect(commands()).toEqual([
      {
        type: "INCOME",
        idempotencyKey: expect.any(String),
        effectiveAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/),
        description: "December salary",
        assetAccountId: BANK_ARS.id,
        incomeLines: [{ accountId: EARNINGS.id, amount: { currency: "ARS", amount: "1000.50" } }],
      },
    ]);
  });

  it("starts empty after recording, under a new key", async () => {
    const { commands } = await setup("Gasto");
    await fillDollarExpense();
    await record();
    await screen.findByText("Operación registrada");
    expect(screen.getByLabelText("Nota (opcional)")).toHaveValue("");
    await fillDollarExpense();
    await record();
    await waitFor(() => expect(commands()).toHaveLength(2));
    expect(commands()[1]!.idempotencyKey).not.toBe(commands()[0]!.idempotencyKey);
  });

  it("shows every missing field and sends nothing", async () => {
    const { commands } = await setup("Gasto");
    await record();
    expect(await screen.findByText("Elija una cuenta.")).toBeInTheDocument();
    expect(screen.getByText("Elija una categoría.")).toBeInTheDocument();
    expect(screen.getByText("Ingrese un importe.")).toBeInTheDocument();
    expect(screen.queryByText("Describa la operación.")).not.toBeInTheDocument();
    expect(commands()).toEqual([]);
  });

  it("asks an opening balance, which has no category, for its description", async () => {
    await setup("Saldo inicial");
    expect(screen.queryByRole("button", { name: /Categoría$/ })).not.toBeInTheDocument();
    await record();
    expect(await screen.findByText("Describa la operación.")).toBeInTheDocument();
  });

  it("offers the categories of the operation's type", async () => {
    await setup("Gasto");
    expect(await optionsOf("Categoría")).toEqual(["Pharmacy", "Groceries"]);
    await userEvent.click(screen.getByRole("tab", { name: "Ingreso" }));
    expect(await optionsOf("Categoría")).toEqual(["Pay"]);
  });

  it("says where categories are made when the type has none yet", async () => {
    await setup("Gasto", () => POSTED, {}, { "category.list": () => [PAY] });
    const link = screen.getByRole("link", { name: "Ajustes → Categorías" });
    expect(link).toHaveAttribute("href", `/l/${LEDGER_A}/categories`);
    expect(link.parentElement).toHaveTextContent("Todavía no hay categorías para este tipo. Créelas en Ajustes → Categorías.");
  });

  it("explains that a book made before categories records no spending, instead of a form that cannot work", async () => {
    const old = ACCOUNTS.filter((a) => a.id !== SPENDING.id && a.id !== EARNINGS.id);
    await setup("Gasto", () => POSTED, {}, { "account.list": () => old });
    expect(screen.getByText("Este libro se creó antes de las categorías y no admite gastos ni ingresos. Use un libro nuevo.")).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Transferencia" }));
    expect(screen.getByRole("form")).toBeInTheDocument();
  });

  it("asks for the amount only once the account says its currency", async () => {
    await setup("Gasto");
    expect(screen.getByLabelText("Importe")).toBeDisabled();
    await choose("Pagado desde", "Bank (ARS)");
    expect(screen.getByLabelText("Importe (ARS)")).toBeEnabled();
    await choose("Pagado desde", "Dollars (USD)");
    expect(screen.getByLabelText("Importe (USD)")).toBeEnabled();
  });

  it("transfers only to another account in the same currency, with no note needed", async () => {
    const { commands, inputsOf } = await setup("Transferencia");
    await choose("Desde", "Bank (ARS)");
    expect(await optionsOf("Hacia")).toEqual(["Cash (ARS)"]);
    await choose("Hacia", "Cash (ARS)");
    await choose("Categoría", "Saving");
    await type("Importe (ARS)", "50");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ type: "TRANSFER", description: "", fromAccountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: { currency: "ARS", amount: "50" } });
    expect(inputsOf("operation.post")[0]).toMatchObject({ categoryId: SAVING.id });
  });

  it.each(["Transferencia", "Conversión"])("offers no fee on the %s form", async (tab) => {
    await setup(tab);
    expect(screen.getByLabelText("Nota (opcional)")).toBeInTheDocument();
    expect(screen.queryByText(/comisión/i)).not.toBeInTheDocument();
  });

  it("converts with both amounts, each required", async () => {
    const { commands, inputsOf } = await setup("Conversión");
    await choose("Desde", "Dollars (USD)");
    expect(await optionsOf("Hacia")).toEqual(["Bank (ARS)", "Cash (ARS)", "Euros (EUR)"]);
    await choose("Hacia", "Bank (ARS)");
    await choose("Categoría", "Exchange");
    await type("Nota (opcional)", "Sold dollars");
    await record();
    expect(await screen.findAllByText("Ingrese un importe.")).toHaveLength(2);
    expect(commands()).toEqual([]);
    expect(screen.queryByLabelText(/Valor en/)).not.toBeInTheDocument();
    await type("Usted entrega (USD)", "10");
    await type("Usted recibe (ARS)", "13000");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ from: { currency: "USD", amount: "10" }, to: { currency: "ARS", amount: "13000" } });
    expect(inputsOf("operation.post")[0]).toMatchObject({ categoryId: EXCHANGE.id });
  });

  it("records an opening balance in a foreign currency as its account and amount alone", async () => {
    const { commands, inputsOf } = await setup("Saldo inicial");
    await choose("Cuenta", "Dollars (USD)");
    await type("Importe (USD)", "500");
    await type("Descripción", "Savings");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toEqual({
      type: "OPENING_BALANCE",
      idempotencyKey: expect.any(String),
      effectiveAt: expect.any(String),
      description: "Savings",
      accountId: BANK_USD.id,
      amount: { currency: "USD", amount: "500" },
    });
    expect(inputsOf("operation.post")[0]).not.toHaveProperty("categoryId");
  });

  describe("between two crypto currencies", () => {
    const USDC = account(41, { name: "Stable", kind: "ASSET", currency: "USDC" });
    const BTC = account(42, { name: "Coins", kind: "ASSET", currency: "BTC" });
    const crypto = {
      currencies: [...LEDGER.currencies, { code: "USDC", kind: "CRYPTO" as const, scale: 6 }, { code: "BTC", kind: "CRYPTO" as const, scale: 8 }],
    };
    const books = { "account.list": () => [...ACCOUNTS, USDC, BTC] };

    it("converts with the two amounts alone, and shows the rate they stand for", async () => {
      const { commands } = await setup("Conversión", () => POSTED, crypto, books);
      await choose("Desde", "Stable (USDC)");
      await choose("Hacia", "Coins (BTC)");
      await choose("Categoría", "Exchange");
      await type("Usted entrega (USDC)", "1000");
      expect(screen.queryByText(/^1 BTC =/)).not.toBeInTheDocument();
      await type("Usted recibe (BTC)", "0,0125");
      expect(screen.getByText("1 BTC = 80.000 USDC")).toBeInTheDocument();
      await record();
      await waitFor(() => expect(commands()).toHaveLength(1));
      expect(commands()[0]).toEqual({
        type: "CONVERSION",
        idempotencyKey: expect.any(String),
        effectiveAt: expect.any(String),
        description: "",
        fromAccountId: USDC.id,
        toAccountId: BTC.id,
        from: { currency: "USDC", amount: "1000" },
        to: { currency: "BTC", amount: "0.0125" },
      });
    });

    const inForeign = async (from: string, to?: string) => {
      await choose(from, "Stable (USDC)");
      if (to !== undefined) await choose(to, "Coins (BTC)");
    };
    it.each<[string, () => Promise<void>]>([
      ["Gasto", () => inForeign("Pagado desde")],
      ["Ingreso", () => inForeign("Recibido en")],
      ["Transferencia", () => inForeign("Desde")],
      ["Conversión", () => inForeign("Desde", "Hacia")],
      ["Saldo inicial", () => inForeign("Cuenta")],
      [
        "Ajuste",
        async () => {
          await inForeign("Cuenta");
          await choose("El saldo debe", "Subir");
        },
      ],
    ])("asks no rate, cost or value on %s", async (tab, fill) => {
      await setup(tab, () => POSTED, crypto, books);
      await fill();
      const form = screen.getByRole("form");
      expect(within(form).queryByText(/tipo de cambio|cotización|costo|cuánto|valía|valor/i)).not.toBeInTheDocument();
      expect(within(form).queryByLabelText(/tipo de cambio|cotización|costo|cuánto|valía|valor/i)).not.toBeInTheDocument();
    });
  });

  it("requires a reason for an adjustment", async () => {
    const { commands } = await setup("Ajuste");
    await choose("Cuenta", "Cash (ARS)");
    await choose("El saldo debe", "Bajar");
    await type("Importe (ARS)", "3");
    await type("Descripción", "Cash count");
    await record();
    expect(await screen.findByText("Indique por qué se ajusta el saldo.")).toBeInTheDocument();
    await type("Motivo", "Counted the drawer");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ direction: "DECREASE", reason: "Counted the drawer" });
  });

  it("explains any other rejection and keeps the draft", async () => {
    await setup("Gasto", () => {
      throw apiError("2026-11-05 is on or before the lock date 2026-11-30", { code: "UNPROCESSABLE_CONTENT", appCode: "PERIOD_LOCKED" });
    });
    await fillDollarExpense();
    await record();
    expect(await screen.findByRole("alert")).toHaveTextContent("Esa fecha está en un período bloqueado");
    expect(screen.getByLabelText("Nota (opcional)")).toHaveValue("Lunch");
  });

  it("sends one request for a double click", async () => {
    let finish!: (value: unknown) => void;
    const { commands } = await setup("Gasto", () => new Promise((resolve) => (finish = resolve)));
    await fillDollarExpense();
    await userEvent.dblClick(screen.getByRole("button", { name: "Registrar operación" }));
    await waitFor(() => expect(commands()).toHaveLength(1));
    finish(POSTED);
    await screen.findByText("Operación registrada");
    expect(commands()).toHaveLength(1);
  });

  it("points to the journal when an earlier attempt was saved, and records another only on request", async () => {
    let attempts = 0;
    const { commands } = await setup("Gasto", () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError("Failed to fetch");
      if (attempts === 2) throw apiError("raw", { code: "CONFLICT", appCode: "IDEMPOTENCY_CONFLICT" });
      return POSTED;
    });
    await fillDollarExpense();
    await record();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar");
    await type("Nota (opcional)", " with Ana");
    await record();
    const link = await screen.findByRole("link", { name: "Abrir Movimientos" });
    expect(link).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
    await userEvent.click(screen.getByRole("button", { name: "Registrar esto como otra operación" }));
    expect(commands()).toHaveLength(2);
    await record();
    await screen.findByText("Operación registrada");
    expect(commands()[1]!.idempotencyKey).toBe(commands()[0]!.idempotencyKey);
    expect(commands()[2]!.idempotencyKey).not.toBe(commands()[0]!.idempotencyKey);
  });

  describe("leaving an account below zero", () => {
    const belowZero = apiError("raw server text", {
      code: "UNPROCESSABLE_CONTENT",
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: BANK_USD.id, name: "Dollars", currency: "USD", current: "4", resulting: "-6" }],
    });
    const refusedOnce = () => {
      let attempts = 0;
      return () => {
        attempts += 1;
        if (attempts === 1) throw belowZero;
        return POSTED;
      };
    };
    const question = () => screen.findByRole("dialog", { name: "El saldo quedaría en negativo" });
    const answered = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    it("asks first, and on «Registrar igual» records the same request, confirmed", async () => {
      const { commands, inputsOf } = await setup("Gasto", refusedOnce());
      await fillDollarExpense();
      await record();
      const dialog = await question();
      expect(dialog).toHaveTextContent("Saldo actual4,00 USD");
      expect(dialog).toHaveTextContent("Saldo resultante-6,00 USD");
      await quickUser().click(within(dialog).getByRole("button", { name: "Registrar igual" }));
      expect(await screen.findByText("Operación registrada")).toBeInTheDocument();
      await answered();
      const [first, second] = commands();
      expect(second).toEqual(first);
      expect(inputsOf("operation.post").map((input) => input.confirmed)).toEqual([false, true]);
      expect(inputsOf("operation.post")[1]).toMatchObject({ categoryId: GROCERIES.id });
    });

    it.each([
      ["«Cancelar»", async () => quickUser().click(within(await question()).getByRole("button", { name: "Cancelar" }))],
      ["the close button", async () => quickUser().click(within(await question()).getByRole("button", { name: "Cerrar" }))],
      ["Escape", () => quickUser().keyboard("{Escape}")],
    ])("keeps the draft on leaving with %s, and dates what is saved next as the field says", async (_how, leave) => {
      const { commands, inputsOf } = await setup("Gasto", refusedOnce());
      await fillDollarExpense();
      await typeDate("Fecha", "2026-12-01");
      await typeTime("Hora", "09:00");
      await record();
      await question();
      await leave();
      await answered();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Importe (USD)")).toHaveValue("10");
      await typeTime("Hora", "10:30");
      await record();
      await screen.findByText("Operación registrada");
      expect(commands().map((command) => command.effectiveAt)).toEqual(["2026-12-01T09:00:00Z", "2026-12-01T10:30:00Z"]);
      expect(commands()[1]!.idempotencyKey).toBe(commands()[0]!.idempotencyKey);
      expect(inputsOf("operation.post").map((input) => input.confirmed)).toEqual([false, false]);
    });
  });

  it("warns about a possible duplicate after recording", async () => {
    await setup("Gasto", () => ({ ...POSTED, warnings: [{ operationId: "other", reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }] }));
    await fillDollarExpense();
    await record();
    expect(await screen.findByText("Puede que sea un duplicado")).toBeInTheDocument();
    expect(screen.getByText(/Si sobra una, anúlela en Movimientos\./)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Abrir Movimientos" })[0]).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
  });

  it("asks for an account first in a new ledger", async () => {
    await renderInLedger(<NewOperationScreen />, { "account.list": () => SYSTEM_ACCOUNTS });
    expect(await screen.findByRole("link", { name: "Crear una cuenta" })).toHaveAttribute("href", `/l/${LEDGER_A}/accounts`);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("sends nothing for %s, not even with Enter", async (_who, ledger) => {
    const { commands } = await setup("Gasto", () => POSTED, ledger);
    await fillDollarExpense();
    await type("Nota (opcional)", "{Enter}");
    await record();
    expect(commands()).toEqual([]);
  });

  it("can be filled in and recorded with the keyboard only", async () => {
    const { commands, inputsOf } = await setup("Gasto");
    screen.getByRole("tab", { name: "Gasto" }).focus();
    const pick = async (keys: string) => {
      await userEvent.keyboard("{Enter}");
      await screen.findByRole("listbox");
      await userEvent.keyboard(`${keys}{Enter}`);
      await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    };
    const reach = async (name: string) => {
      for (let i = 0; i < 12; i++) {
        await userEvent.tab();
        const labels = (document.activeElement as HTMLInputElement | null)?.labels;
        const label = [...(labels ?? [])].map((l) => l.textContent).join() || document.activeElement?.textContent || "";
        const labelledBy = (document.activeElement?.getAttribute("aria-labelledby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
        if (`${label} ${labelledBy}`.includes(name)) return;
      }
      throw new Error(`Tab never reached ${name}`);
    };
    await reach("Pagado desde");
    await pick("Bank");
    await reach("Categoría");
    await pick("Groceries");
    await reach("Importe");
    await userEvent.keyboard("7");
    await reach("Nota (opcional)");
    await userEvent.keyboard("Coffee{Enter}");
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ assetAccountId: BANK_ARS.id, lines: [{ accountId: SPENDING.id, amount: { amount: "7" } }], description: "Coffee" });
    expect(inputsOf("operation.post")[0]).toMatchObject({ categoryId: GROCERIES.id });
  });
});
