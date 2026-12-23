import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, CARD_ARS, CASH_ARS } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf } from "@/lib/testing/user";
import { AssertionsScreen } from ".";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") }));
afterEach(() => void vi.useRealTimers());

const CLEAN = { findings: [], checkedEntries: 4 };
const mismatch = (accountId: string) => ({ code: "ASSERTION_MISMATCH", accountId, message: "Se declaró 1000 y la contabilidad da 988.5 al 2026-12-01T13:00:00.000Z" });

const setup = (handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(<AssertionsScreen />, { "account.list": () => ACCOUNTS, "operation.assert": () => undefined, "audit.integrityCheck": () => CLEAN, ...handlers }, ledger);
const declare = () => userEvent.click(screen.getByRole("button", { name: "Declarar saldo" }));

describe("declaring a balance", () => {
  it("offers the accounts that hold money, not the ones of the posting rules", async () => {
    await setup();
    await screen.findByRole("form", { name: "Saldo" });
    const labels = await optionsOf("Cuenta");
    expect(labels).toContain("Card (ARS)");
    expect(labels).not.toContain("Food");
    expect(labels.join()).not.toContain("Clearing");
  });

  it("checks the amount against the decimals of the account's currency", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Saldo" });
    await declare();
    expect(await screen.findByText("Elija una cuenta.")).toBeInTheDocument();
    await choose("Cuenta", "Bank (ARS)");
    await userEvent.type(screen.getByLabelText("Saldo (ARS)"), "10,123");
    await declare();
    expect(await screen.findByText("Los importes en ARS tienen como máximo 2 decimales.")).toBeInTheDocument();
    expect(inputsOf("operation.assert")).toEqual([]);
  });

  it("sends a debt as a negative amount, and checks the books right after", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Card (ARS)");
    await userEvent.type(screen.getByLabelText("Saldo (ARS)"), "-1500,50");
    await userEvent.type(screen.getByLabelText("Comprobante"), "Statement 12");
    await declare();
    await waitFor(() => expect(inputsOf("audit.integrityCheck")).toHaveLength(1));
    expect(inputsOf("operation.assert")).toEqual([
      { ledgerId: LEDGER_A, accountId: CARD_ARS.id, asOf: "2026-12-23T12:00:00Z", nativeAmount: "-1500.50", evidenceRef: "Statement 12" },
    ]);
    expect(await screen.findByText(/No se encontraron errores en Card \(ARS\)/)).toBeInTheDocument();
    expect(screen.getByLabelText("Saldo (ARS)")).toHaveValue("");
  });

  it("accepts zero and leaves the evidence out when there is none", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Cash (ARS)");
    await userEvent.type(screen.getByLabelText("Saldo (ARS)"), "0");
    await declare();
    await waitFor(() => expect(inputsOf("operation.assert")).toEqual([{ ledgerId: LEDGER_A, accountId: CASH_ARS.id, asOf: expect.any(String), nativeAmount: "0" }]));
  });

  it("keeps the form and checks nothing when the server refuses", async () => {
    const { inputsOf } = await setup({
      "operation.assert": () => {
        throw apiError("Not allowed", { code: "FORBIDDEN" });
      },
    });
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Cash (ARS)");
    await userEvent.type(screen.getByLabelText("Saldo (ARS)"), "5");
    await declare();
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
    expect(screen.getByLabelText("Saldo (ARS)")).toHaveValue("5");
    expect(inputsOf("audit.integrityCheck")).toEqual([]);
  });

  it("lets a viewer check the books but not declare", async () => {
    const { inputsOf } = await setup({}, { role: "VIEWER" });
    await screen.findByRole("form", { name: "Saldo" });
    expect(screen.getByRole("button", { name: "Declarar saldo" })).toHaveAttribute("aria-disabled", "true");
    await choose("Cuenta", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Verificar la contabilidad ahora" }));
    expect(await screen.findByText(/No se encontraron errores/)).toBeInTheDocument();
    expect(inputsOf("operation.assert")).toEqual([]);
  });
});

describe("the last integrity check", () => {
  it("shows what it found in the chosen account, in words, and mentions the rest", async () => {
    await setup({ "audit.integrityCheck": () => ({ findings: [mismatch(BANK_ARS.id), mismatch(CASH_ARS.id), { code: "SEQ_GAP", message: "gap" }], checkedEntries: 4 }) });
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Bank (ARS)");
    expect(screen.getByText("La contabilidad todavía no se verificó.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Verificar la contabilidad ahora" }));
    expect(await screen.findByText("Usted declaró 1.000,00 ARS el 1 dic 2026, 13:00, pero la contabilidad indica 988,50 ARS.")).toBeInTheDocument();
    expect(screen.getByText("Se encontraron 2 problemas más en otra parte del libro.")).toBeInTheDocument();
    expect(screen.getByText(/Verificado el 23 dic 2026/)).toBeInTheDocument();
  });

  it("shows a finding it does not know as it comes, even an amount in scientific notation", async () => {
    const message = "Se declaró 1e-18 y la contabilidad da 0 al 2026-12-01T13:00:00.000Z";
    await setup({ "audit.integrityCheck": () => ({ findings: [{ code: "ASSERTION_MISMATCH", accountId: BANK_ARS.id, message }], checkedEntries: 4 }) });
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Verificar la contabilidad ahora" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("says when the check itself failed", async () => {
    await setup({
      "audit.integrityCheck": () => {
        throw new Error("Failed to fetch");
      },
    });
    await screen.findByRole("form", { name: "Saldo" });
    await choose("Cuenta", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Verificar la contabilidad ahora" }));
    expect(await screen.findByText(/No se pudo conectar con el servidor/)).toBeInTheDocument();
  });
});
