import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCOUNTS, BANK_ARS, CASH_ARS, FOOD, SALARY, UNRECONCILED, account, type TestAccount } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf } from "@/lib/testing/user";
import { AccountsScreen } from ".";

const SAVINGS = account(10, { name: "Savings", kind: "ASSET", currency: "ARS", parentId: BANK_ARS.id });
const OLD = account(11, { name: "Old bank", kind: "ASSET", currency: "ARS", status: "CLOSED" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/;

const setup = (accounts: TestAccount[], handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(<AccountsScreen />, { "account.list": () => accounts, ...handlers }, ledger);
const openForm = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Nueva cuenta" }));
  return within(await screen.findByRole("dialog", { name: "Nueva cuenta" }));
};

describe("AccountsScreen", () => {
  it("groups accounts by kind and nests children under their parent", async () => {
    await setup([BANK_ARS, SAVINGS, SALARY, FOOD]);
    const assets = await screen.findByRole("list", { name: "Activos" });
    expect(screen.getByRole("list", { name: "Categorías de ingreso" })).toHaveTextContent("Salary");
    expect(screen.getByRole("list", { name: "Categorías de gasto" })).toHaveTextContent("Food");
    expect(screen.queryByRole("list", { name: "Pasivos" })).not.toBeInTheDocument();
    const nested = within(assets).getByRole("list", { name: "Dentro de Bank" });
    expect(nested).toHaveTextContent("Savings");
    expect(nested).not.toHaveTextContent("Bank");
  });

  it("labels system accounts and gives them no close button", async () => {
    await setup([UNRECONCILED, FOOD]);
    const system = (await screen.findByText("Unreconciled Difference")).closest("li")!;
    expect(within(system).getByText("Sistema")).toBeInTheDocument();
    expect(within(system).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar Food" })).toBeInTheDocument();
  });

  it("creates an asset account under an id made here and refreshes the list", async () => {
    let list = [BANK_ARS];
    const { inputsOf } = await setup([], {
      "account.list": () => list,
      "account.create": ({ accountId }: { accountId: string }) => {
        list = [BANK_ARS, CASH_ARS];
        return { accountId, replayed: false };
      },
    });
    const form = await openForm();
    await userEvent.type(form.getByLabelText("Nombre"), "Cash");
    await choose("Tipo", "Efectivo");
    await choose("Moneda", "ARS");
    await choose("Dentro de", "Bank (ARS)");
    await userEvent.click(form.getByRole("button", { name: "Crear cuenta" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("account.create")).toEqual([
      {
        ledgerId: LEDGER_A,
        accountId: expect.stringMatching(UUID),
        kind: "ASSET",
        name: "Cash",
        subtype: "CASH",
        currency: "ARS",
        parentId: BANK_ARS.id,
        openedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      },
    ]);
    expect(await screen.findByRole("button", { name: "Cerrar Cash" })).toBeInTheDocument();
  });

  it.each(["Activo", "Pasivo"])("requires a currency for: %s", async (kind) => {
    const { inputsOf } = await setup([]);
    const form = await openForm();
    await choose("Clase", kind);
    await userEvent.type(form.getByLabelText("Nombre"), "Thing");
    await userEvent.click(form.getByRole("button", { name: "Crear cuenta" }));
    expect(await form.findByText("Elija una moneda.")).toBeInTheDocument();
    expect(inputsOf("account.create")).toEqual([]);
  });

  it.each([
    ["Categoría de ingreso", "INCOME"],
    ["Categoría de gasto", "EXPENSE"],
  ])("asks no currency for: %s", async (label, kind) => {
    const { inputsOf } = await setup([BANK_ARS, SALARY, FOOD], { "account.create": () => ({ accountId: "x", replayed: false }) });
    const form = await openForm();
    await choose("Clase", label);
    expect(form.queryByRole("button", { name: /Currency$/ })).not.toBeInTheDocument();
    await userEvent.type(form.getByLabelText("Nombre"), "Thing");
    await userEvent.click(form.getByRole("button", { name: "Crear cuenta" }));
    await waitFor(() => expect(inputsOf("account.create")).toHaveLength(1));
    expect(inputsOf("account.create")[0]).toMatchObject({ kind, name: "Thing", subtype: "CUSTOM" });
    expect(inputsOf("account.create")[0]).not.toHaveProperty("currency");
  });

  it("offers as parents only open accounts of the same kind that are not system accounts", async () => {
    await setup([...ACCOUNTS, OLD]);
    await openForm();
    await choose("Clase", "Categoría de gasto");
    expect(await optionsOf("Dentro de")).toEqual(["Ninguna", "Food"]);
  });

  it("shows why the server refuses to close an account", async () => {
    await setup([BANK_ARS], {
      "account.close": () => {
        throw apiError("accountId: the account still holds 10 ARS (10 functional); empty it before closing", { code: "BAD_REQUEST", appCode: "VALIDATION" });
      },
    });
    await userEvent.click(await screen.findByRole("button", { name: "Cerrar Bank" }));
    expect(await screen.findByText("Bank: The account still holds 10 ARS (10 functional); empty it before closing")).toBeInTheDocument();
  });

  it("keeps closed accounts behind a toggle and can reopen them", async () => {
    const { inputsOf } = await setup([BANK_ARS, OLD], { "account.reopen": () => undefined });
    await screen.findByText("Bank");
    expect(screen.queryByText("Old bank")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Mostrar cuentas cerradas" }));
    expect(within(screen.getByText("Old bank").closest("li")!).getByText("Cerrada")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reabrir Old bank" }));
    await waitFor(() => expect(inputsOf("account.reopen")).toEqual([{ ledgerId: LEDGER_A, accountId: OLD.id }]));
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("writes nothing for %s, by mouse or keyboard", async (_who, ledger) => {
    const { calls } = await setup([BANK_ARS], {}, ledger);
    const create = await screen.findByRole("button", { name: "Nueva cuenta" });
    const close = screen.getByRole("button", { name: "Cerrar Bank" });
    expect(create).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(create);
    await userEvent.click(close);
    close.focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.map((call) => call.path)).toEqual(["ledger.overview", "account.list"]);
  });

  it("explains a list that could not be loaded", async () => {
    await setup([], {
      "account.list": () => {
        throw apiError("Algo salió mal.", { code: "INTERNAL_SERVER_ERROR" });
      },
    });
    expect(await screen.findByText("No se pudieron cargar las cuentas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
