import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, CASH_ARS, FOOD, SALARY, SYSTEM_ACCOUNTS } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf } from "@/lib/testing/user";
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
const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);
const record = () => userEvent.click(screen.getByRole("button", { name: "Record operation" }));

async function fillDollarExpense() {
  await choose("Paid from", "Dollars (USD)");
  await choose("Category", "Food");
  await type("Amount (USD)", "10");
  await type("Description", "Lunch");
}

describe("NewOperationScreen", () => {
  it("records an income", async () => {
    const { commands, inputsOf } = await setup("Income");
    await choose("Received in", "Bank (ARS)");
    await choose("Category", "Salary");
    await type("Amount (ARS)", "1000.50");
    await type("Description", "December salary");
    await record();
    expect(await screen.findByText("Operation recorded")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the journal" })).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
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
    const { commands } = await setup("Expense");
    await fillDollarExpense();
    await record();
    await screen.findByText("Operation recorded");
    expect(screen.getByLabelText("Description")).toHaveValue("");
    await fillDollarExpense();
    await record();
    await waitFor(() => expect(commands()).toHaveLength(2));
    expect(commands()[1]!.idempotencyKey).not.toBe(commands()[0]!.idempotencyKey);
  });

  it("shows every missing field and sends nothing", async () => {
    const { commands } = await setup("Expense");
    await record();
    expect(await screen.findByText("Choose an account.")).toBeInTheDocument();
    expect(screen.getByText("Choose a category.")).toBeInTheDocument();
    expect(screen.getByText("Enter an amount.")).toBeInTheDocument();
    expect(screen.getByText("Describe the operation.")).toBeInTheDocument();
    expect(commands()).toEqual([]);
  });

  it("asks for the amount only once the account says its currency", async () => {
    await setup("Expense");
    expect(screen.getByLabelText("Amount")).toBeDisabled();
    await choose("Paid from", "Bank (ARS)");
    expect(screen.getByLabelText("Amount (ARS)")).toBeEnabled();
    await choose("Paid from", "Dollars (USD)");
    expect(screen.getByLabelText("Amount (USD)")).toBeEnabled();
  });

  it("transfers only to another account in the same currency, with an optional fee", async () => {
    const { commands } = await setup("Transfer");
    await choose("From", "Bank (ARS)");
    expect(await optionsOf("To")).toEqual(["Cash (ARS)"]);
    await choose("To", "Cash (ARS)");
    await type("Amount (ARS)", "50");
    await type("Description", "ATM");
    await userEvent.click(screen.getByRole("checkbox", { name: "There was a fee" }));
    await type("Fee (ARS)", "2");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ type: "TRANSFER", fromAccountId: BANK_ARS.id, toAccountId: CASH_ARS.id, fee: { amount: { currency: "ARS", amount: "2" } } });
  });

  it("converts with both amounts, each required", async () => {
    const { commands } = await setup("Conversion");
    await choose("From", "Dollars (USD)");
    expect(await optionsOf("To")).toEqual(["Bank (ARS)", "Cash (ARS)", "Euros (EUR)"]);
    await choose("To", "Bank (ARS)");
    await type("Description", "Sold dollars");
    await record();
    expect(await screen.findAllByText("Enter an amount.")).toHaveLength(2);
    expect(commands()).toEqual([]);
    expect(screen.queryByLabelText(/Value in/)).not.toBeInTheDocument();
    await type("You give (USD)", "10");
    await type("You get (ARS)", "13000");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ from: { currency: "USD", amount: "10" }, to: { currency: "ARS", amount: "13000" } });
  });

  it("asks a foreign opening balance what it cost", async () => {
    const { commands } = await setup("Opening balance");
    await choose("Account", "Bank (ARS)");
    expect(screen.queryByRole("button", { name: /Cost in ARS$/ })).not.toBeInTheDocument();
    await choose("Account", "Dollars (USD)");
    await type("Amount (USD)", "100");
    await type("Description", "Savings");
    await record();
    expect(await screen.findByText("Say how the cost is known.")).toBeInTheDocument();
    await choose("Cost in ARS", "I know what it cost");
    await type("What it cost (ARS)", "120000");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ accountId: BANK_USD.id, cost: { kind: "EXPLICIT", functional: { currency: "ARS", amount: "120000" } } });
  });

  it("requires a reason for an adjustment", async () => {
    const { commands } = await setup("Adjustment");
    await choose("Account", "Cash (ARS)");
    await choose("The balance should go", "Down");
    await type("Amount (ARS)", "3");
    await type("Description", "Cash count");
    await record();
    expect(await screen.findByText("Say why the balance is adjusted.")).toBeInTheDocument();
    await type("Reason", "Counted the drawer");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ direction: "DECREASE", reason: "Counted the drawer" });
  });

  it.each(["RATE_STALE", "RATE_NOT_FOUND"])("on %s offers to add the rate, or to give one with a reason", async (appCode) => {
    let attempts = 0;
    const { commands } = await setup("Expense", () => {
      attempts += 1;
      if (attempts === 1) throw apiError("raw", { code: "UNPROCESSABLE_CONTENT", appCode });
      return POSTED;
    });
    await fillDollarExpense();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "09:00" } });
    await record();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/exchange rate for that currency/);
    expect(within(alert).getByRole("link", { name: "Add a USD/ARS rate" })).toHaveAttribute("href", `/l/${LEDGER_A}/rates?base=USD&quote=ARS&at=2026-12-01T12%3A00%3A00Z`);
    await userEvent.click(within(alert).getByRole("button", { name: "Give a rate for this operation only" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await type("Rate (ARS per 1 USD)", "1300.5");
    await record();
    expect(await screen.findByText("Say why this rate applies.")).toBeInTheDocument();
    expect(commands()).toHaveLength(1);
    await type("Reason for this rate", "Card statement");
    await record();
    await waitFor(() => expect(commands()).toHaveLength(2));
    expect(commands()[1]).toMatchObject({ rateOverrides: [{ base: "USD", quote: "ARS", rate: "1300.5", reason: "Card statement" }] });
    expect(commands()[1]!.idempotencyKey).toBe(commands()[0]!.idempotencyKey);
  });

  it("explains any other rejection and keeps the draft", async () => {
    await setup("Expense", () => {
      throw apiError("2026-11-05 is on or before the lock date 2026-11-30", { code: "UNPROCESSABLE_CONTENT", appCode: "PERIOD_LOCKED" });
    });
    await fillDollarExpense();
    await record();
    expect(await screen.findByRole("alert")).toHaveTextContent("That date is in a locked period");
    expect(screen.getByLabelText("Description")).toHaveValue("Lunch");
  });

  it("sends one request for a double click", async () => {
    let finish!: (value: unknown) => void;
    const { commands } = await setup("Expense", () => new Promise((resolve) => (finish = resolve)));
    await fillDollarExpense();
    await userEvent.dblClick(screen.getByRole("button", { name: "Record operation" }));
    await waitFor(() => expect(commands()).toHaveLength(1));
    finish(POSTED);
    await screen.findByText("Operation recorded");
    expect(commands()).toHaveLength(1);
  });

  it("points to the journal when an earlier attempt was saved, and records another only on request", async () => {
    let attempts = 0;
    const { commands } = await setup("Expense", () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError("Failed to fetch");
      if (attempts === 2) throw apiError("raw", { code: "CONFLICT", appCode: "IDEMPOTENCY_CONFLICT" });
      return POSTED;
    });
    await fillDollarExpense();
    await record();
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be reached");
    await type("Description", " with Ana");
    await record();
    const link = await screen.findByRole("link", { name: "Open the journal" });
    expect(link).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
    await userEvent.click(screen.getByRole("button", { name: "Record this as another operation" }));
    expect(commands()).toHaveLength(2);
    await record();
    await screen.findByText("Operation recorded");
    expect(commands()[1]!.idempotencyKey).toBe(commands()[0]!.idempotencyKey);
    expect(commands()[2]!.idempotencyKey).not.toBe(commands()[0]!.idempotencyKey);
  });

  it("warns about a possible duplicate after recording", async () => {
    await setup("Expense", () => ({ ...POSTED, warnings: [{ operationId: "other", reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }] }));
    await fillDollarExpense();
    await record();
    expect(await screen.findByText("This may be a duplicate")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Open the journal" })[0]).toHaveAttribute("href", `/l/${LEDGER_A}/journal`);
  });

  it("asks for an account first in a new ledger", async () => {
    await renderInLedger(<NewOperationScreen />, { "account.list": () => SYSTEM_ACCOUNTS });
    expect(await screen.findByRole("link", { name: "Create an account" })).toHaveAttribute("href", `/l/${LEDGER_A}/accounts`);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("sends nothing for %s, not even with Enter", async (_who, ledger) => {
    const { commands } = await setup("Expense", () => POSTED, ledger);
    await fillDollarExpense();
    await type("Description", "{Enter}");
    await record();
    expect(commands()).toEqual([]);
  });

  it("can be filled in and recorded with the keyboard only", async () => {
    const { commands } = await setup("Expense");
    screen.getByRole("tab", { name: "Expense" }).focus();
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
    await reach("Paid from");
    await pick("Bank");
    await reach("Category");
    await pick("Food");
    await reach("Amount");
    await userEvent.keyboard("7");
    await reach("Description");
    await userEvent.keyboard("Coffee{Enter}");
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0]).toMatchObject({ assetAccountId: BANK_ARS.id, lines: [{ accountId: FOOD.id, amount: { amount: "7" } }], description: "Coffee" });
  });
});
