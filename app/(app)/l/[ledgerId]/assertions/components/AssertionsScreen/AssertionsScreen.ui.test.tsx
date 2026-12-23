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
const mismatch = (accountId: string) => ({ code: "ASSERTION_MISMATCH", accountId, message: "Declared 1000 but derived 988.5 as of 2026-12-01T13:00:00.000Z" });

const setup = (handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(<AssertionsScreen />, { "account.list": () => ACCOUNTS, "operation.assert": () => undefined, "audit.integrityCheck": () => CLEAN, ...handlers }, ledger);
const declare = () => userEvent.click(screen.getByRole("button", { name: "Declare balance" }));

describe("declaring a balance", () => {
  it("offers the accounts that hold money, not the ones of the posting rules", async () => {
    await setup();
    await screen.findByRole("form", { name: "Balance" });
    const labels = await optionsOf("Account");
    expect(labels).toContain("Card (ARS)");
    expect(labels).not.toContain("Food");
    expect(labels.join()).not.toContain("Clearing");
  });

  it("checks the amount against the decimals of the account's currency", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Balance" });
    await declare();
    expect(await screen.findByText("Choose an account.")).toBeInTheDocument();
    await choose("Account", "Bank (ARS)");
    await userEvent.type(screen.getByLabelText("Balance (ARS)"), "10.123");
    await declare();
    expect(await screen.findByText("ARS amounts have at most 2 decimals.")).toBeInTheDocument();
    expect(inputsOf("operation.assert")).toEqual([]);
  });

  it("sends a debt as a negative amount, and checks the books right after", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Card (ARS)");
    await userEvent.type(screen.getByLabelText("Balance (ARS)"), "-1500.50");
    await userEvent.type(screen.getByLabelText("Evidence"), "Statement 12");
    await declare();
    await waitFor(() => expect(inputsOf("audit.integrityCheck")).toHaveLength(1));
    expect(inputsOf("operation.assert")).toEqual([
      { ledgerId: LEDGER_A, accountId: CARD_ARS.id, asOf: "2026-12-23T15:00:00Z", nativeAmount: "-1500.50", evidenceRef: "Statement 12" },
    ]);
    expect(await screen.findByText(/Nothing wrong was found in Card \(ARS\)/)).toBeInTheDocument();
    expect(screen.getByLabelText("Balance (ARS)")).toHaveValue("");
  });

  it("accepts zero and leaves the evidence out when there is none", async () => {
    const { inputsOf } = await setup();
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Cash (ARS)");
    await userEvent.type(screen.getByLabelText("Balance (ARS)"), "0");
    await declare();
    await waitFor(() => expect(inputsOf("operation.assert")).toEqual([{ ledgerId: LEDGER_A, accountId: CASH_ARS.id, asOf: expect.any(String), nativeAmount: "0" }]));
  });

  it("keeps the form and checks nothing when the server refuses", async () => {
    const { inputsOf } = await setup({
      "operation.assert": () => {
        throw apiError("Not allowed", { code: "FORBIDDEN" });
      },
    });
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Cash (ARS)");
    await userEvent.type(screen.getByLabelText("Balance (ARS)"), "5");
    await declare();
    expect(await screen.findByText("Not allowed")).toBeInTheDocument();
    expect(screen.getByLabelText("Balance (ARS)")).toHaveValue("5");
    expect(inputsOf("audit.integrityCheck")).toEqual([]);
  });

  it("lets a viewer check the books but not declare", async () => {
    const { inputsOf } = await setup({}, { role: "VIEWER" });
    await screen.findByRole("form", { name: "Balance" });
    expect(screen.getByRole("button", { name: "Declare balance" })).toHaveAttribute("aria-disabled", "true");
    await choose("Account", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Check the books now" }));
    expect(await screen.findByText(/Nothing wrong was found/)).toBeInTheDocument();
    expect(inputsOf("operation.assert")).toEqual([]);
  });
});

describe("the last integrity check", () => {
  it("shows what it found in the chosen account, in words, and mentions the rest", async () => {
    await setup({ "audit.integrityCheck": () => ({ findings: [mismatch(BANK_ARS.id), mismatch(CASH_ARS.id), { code: "SEQ_GAP", message: "gap" }], checkedEntries: 4 }) });
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Bank (ARS)");
    expect(screen.getByText("The books have not been checked yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check the books now" }));
    expect(await screen.findByText("You declared 1,000.00 ARS on Dec 1, 2026, 10:00, but the books say 988.50 ARS.")).toBeInTheDocument();
    expect(screen.getByText("2 more problems were found elsewhere in the ledger.")).toBeInTheDocument();
    expect(screen.getByText(/Checked Dec 23, 2026, 12:00/)).toBeInTheDocument();
  });

  it("shows a finding it does not know as it comes, even an amount in scientific notation", async () => {
    const message = "Declared 1e-18 but derived 0 as of 2026-12-01T13:00:00.000Z";
    await setup({ "audit.integrityCheck": () => ({ findings: [{ code: "ASSERTION_MISMATCH", accountId: BANK_ARS.id, message }], checkedEntries: 4 }) });
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Check the books now" }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("says when the check itself failed", async () => {
    await setup({
      "audit.integrityCheck": () => {
        throw new Error("Failed to fetch");
      },
    });
    await screen.findByRole("form", { name: "Balance" });
    await choose("Account", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Check the books now" }));
    expect(await screen.findByText(/server could not be reached/)).toBeInTheDocument();
  });
});
