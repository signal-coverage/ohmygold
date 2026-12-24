import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, CASH_ARS, FOOD, SALARY, SYSTEM_ACCOUNTS } from "@/lib/testing/accounts";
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

async function setup(tab: string, post: ApiHandlers[string] = () => POSTED, ledger = {}) {
  const view = await renderInLedger(<NewOperationScreen />, { "account.list": () => ACCOUNTS, "operation.post": post }, { ...LEDGER, ...ledger });
  await userEvent.click(await screen.findByRole("tab", { name: tab }));
  return { ...view, commands: () => view.inputsOf("operation.post").map((input) => input.command as Record<string, unknown>) };
}
const type = (label: string, text: string) => quickUser().type(screen.getByLabelText(label), text);
const record = () => quickUser().click(screen.getByRole("button", { name: "Registrar operación" }));

async function fillDollarExpense() {
  await choose("Pagado desde", "Dollars (USD)");
  await choose("Categoría", "Food");
  await type("Importe (USD)", "10");
  await type("Descripción", "Lunch");
}

describe("NewOperationScreen", () => {
  it("records an income", async () => {
    const { commands, inputsOf } = await setup("Ingreso");
    await choose("Recibido en", "Bank (ARS)");
    await choose("Categoría", "Salary");
    await type("Importe (ARS)", "1000,50");
    await type("Descripción", "December salary");
    await record();
    expect(await screen.findByText("Operación registrada")).toBeInTheDocument();
    expect(screen.getByText("Una vez registrada, una operación no se edita: se anula o se corrige desde Movimientos.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir Movimientos" })).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
    expect(inputsOf("operation.post")[0]).toMatchObject({ ledgerId: LEDGER_A });
    expect(commands()).toEqual([
      {
        type: "INCOME",
        idempotencyKey: expect.any(String),
        effectiveAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/),
        description: "December salary",
        assetAccountId: BANK_ARS.id,
        incomeLines: [{ accountId: SALARY.id, amount: { currency: "ARS", amount: "1000.50" } }],
      },
    ]);
  });

  it("starts empty after recording, under a new key", async () => {
    const { commands } = await setup("Gasto");
    await fillDollarExpense();
    await record();
    await screen.findByText("Operación registrada");
    expect(screen.getByLabelText("Descripción")).toHaveValue("");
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
    expect(screen.getByText("Describa la operación.")).toBeInTheDocument();
    expect(commands()).toEqual([]);
  });

  it("asks for the amount only once the account says its currency", async () => {
    await setup("Gasto");
    expect(screen.getByLabelText("Importe")).toBeDisabled();
    await choose("Pagado desde", "Bank (ARS)");
    expect(screen.getByLabelText("Importe (ARS)")).toBeEnabled();
    await choose("Pagado desde", "Dollars (USD)");
    expect(screen.getByLabelText("Importe (USD)")).toBeEnabled();
  });

  it("transfers only to another account in the same currency", async () => {
    const { commands } = await setup("Transferencia");
    await choose("Desde", "Bank (ARS)");
    expect(await optionsOf("Hacia")).toEqual(["Cash (ARS)"]);
    await choose("Hacia", "Cash (ARS)");
    await type("Importe (ARS)", "50");
    await type("Descripción", "ATM");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ type: "TRANSFER", fromAccountId: BANK_ARS.id, toAccountId: CASH_ARS.id, amount: { currency: "ARS", amount: "50" } });
  });

  it.each(["Transferencia", "Conversión"])("offers no fee on the %s form", async (tab) => {
    await setup(tab);
    expect(screen.getByLabelText("Descripción")).toBeInTheDocument();
    expect(screen.queryByText(/comisión/i)).not.toBeInTheDocument();
  });

  it("converts with both amounts, each required", async () => {
    const { commands } = await setup("Conversión");
    await choose("Desde", "Dollars (USD)");
    expect(await optionsOf("Hacia")).toEqual(["Bank (ARS)", "Cash (ARS)", "Euros (EUR)"]);
    await choose("Hacia", "Bank (ARS)");
    await type("Descripción", "Sold dollars");
    await record();
    expect(await screen.findAllByText("Ingrese un importe.")).toHaveLength(2);
    expect(commands()).toEqual([]);
    expect(screen.queryByLabelText(/Valor en/)).not.toBeInTheDocument();
    await type("Usted entrega (USD)", "10");
    await type("Usted recibe (ARS)", "13000");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ from: { currency: "USD", amount: "10" }, to: { currency: "ARS", amount: "13000" } });
  });

  it("asks a foreign opening balance what it cost", async () => {
    const { commands } = await setup("Saldo inicial");
    await choose("Cuenta", "Bank (ARS)");
    expect(screen.queryByRole("button", { name: /Costo en ARS$/ })).not.toBeInTheDocument();
    await choose("Cuenta", "Dollars (USD)");
    await type("Importe (USD)", "100");
    await type("Descripción", "Savings");
    await record();
    expect(await screen.findByText("Indique cómo se conoce el costo.")).toBeInTheDocument();
    await choose("Costo en ARS", "Sé cuánto costó");
    await type("Cuánto costó (ARS)", "120000");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ accountId: BANK_USD.id, cost: { kind: "EXPLICIT", functional: { currency: "ARS", amount: "120000" } } });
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

  it.each(["RATE_STALE", "RATE_NOT_FOUND"])("on %s offers to add the rate, or to give one with a reason", async (appCode) => {
    let attempts = 0;
    const { commands } = await setup("Gasto", () => {
      attempts += 1;
      if (attempts === 1) throw apiError("raw", { code: "UNPROCESSABLE_CONTENT", appCode });
      return POSTED;
    });
    await fillDollarExpense();
    await typeDate("Fecha", "2026-12-01");
    await typeTime("Hora", "09:00");
    await record();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/tipo de cambio (para|de) esa moneda/);
    expect(within(alert).getByRole("link", { name: "Agregar un tipo de cambio USD/ARS" })).toHaveAttribute("href", `/l/${LEDGER_A}/rates?base=USD&quote=ARS&at=2026-12-01T09%3A00%3A00Z`);
    await userEvent.click(within(alert).getByRole("button", { name: "Indicar un tipo de cambio solo para esta operación" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await type("Cotización (ARS por 1 USD)", "1300,5");
    await record();
    expect(await screen.findByText("Indique por qué corresponde este tipo de cambio.")).toBeInTheDocument();
    expect(commands()).toHaveLength(1);
    await type("Motivo de este tipo de cambio", "Card statement");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(2));
    expect(commands()[1]).toMatchObject({ rateOverrides: [{ base: "USD", quote: "ARS", rate: "1300.5", reason: "Card statement" }] });
    expect(commands()[1]!.idempotencyKey).toBe(commands()[0]!.idempotencyKey);
  });

  it("explains any other rejection and keeps the draft", async () => {
    await setup("Gasto", () => {
      throw apiError("2026-11-05 is on or before the lock date 2026-11-30", { code: "UNPROCESSABLE_CONTENT", appCode: "PERIOD_LOCKED" });
    });
    await fillDollarExpense();
    await record();
    expect(await screen.findByRole("alert")).toHaveTextContent("Esa fecha está en un período bloqueado");
    expect(screen.getByLabelText("Descripción")).toHaveValue("Lunch");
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
    await type("Descripción", " with Ana");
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
    await type("Descripción", "{Enter}");
    await record();
    expect(commands()).toEqual([]);
  });

  it("can be filled in and recorded with the keyboard only", async () => {
    const { commands } = await setup("Gasto");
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
    await pick("Food");
    await reach("Importe");
    await userEvent.keyboard("7");
    await reach("Descripción");
    await userEvent.keyboard("Coffee{Enter}");
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ assetAccountId: BANK_ARS.id, lines: [{ accountId: FOOD.id, amount: { amount: "7" } }], description: "Coffee" });
  });
});
