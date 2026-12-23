import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_USD, FOOD, uuid } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { choose } from "@/lib/testing/user";
import type { RouterOutputs } from "@/lib/trpc/client";
import { StatementScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/reports/statement"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => void vi.useRealTimers());

type Statement = RouterOutputs["report"]["statement"];
const line = (seq: number, native: string, runningNative: string, over: Partial<Statement["lines"][number]> = {}): Statement["lines"][number] => ({
  date: "2026-12-05",
  entryId: uuid(2000 + seq),
  operationId: uuid(1000 + seq),
  seq,
  kind: "POSTING",
  description: `Lunch ${seq}`,
  type: "EXPENSE",
  native,
  functional: native,
  runningNative,
  runningFunctional: runningNative,
  ...over,
});
const STATEMENT: Statement = {
  accountId: BANK_ARS.id,
  currency: "ARS",
  opening: { native: "1000", functional: "1000" },
  lines: [line(4, "-100", "900"), line(5, "100", "1000", { kind: "REVERSAL", type: "REVERSAL", description: "Wrong amount", date: "2026-12-06" })],
  closing: { native: "1000", functional: "1000" },
};
const setup = (statement: Statement = STATEMENT) => renderInLedger(<StatementScreen />, { "account.list": () => ACCOUNTS, "report.statement": () => statement });

describe("account statement", () => {
  it("asks for an account first", async () => {
    const { inputsOf } = await setup();
    expect(await screen.findByText("Choose an account to see its statement")).toBeInTheDocument();
    expect(inputsOf("report.statement")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Update report" }));
    expect(await screen.findByText("Choose an account.")).toBeInTheDocument();
    await choose("Account", "Bank (ARS)");
    await userEvent.click(screen.getByRole("button", { name: "Update report" }));
    expect(await screen.findByRole("table", { name: "Statement of Bank (ARS)" })).toBeInTheDocument();
    expect(inputsOf("report.statement")).toEqual([{ ledgerId: LEDGER_A, accountId: BANK_ARS.id, to: "2026-12-23" }]);
  });

  it("shows the running balance and both rows of a reversed pair", async () => {
    nav.reset(`account=${BANK_ARS.id}&from=2026-12-01`);
    await setup();
    const table = await screen.findByRole("table", { name: "Statement of Bank (ARS)" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent("Opening balance1,000.00");
    expect(rows[1]).toHaveTextContent("Dec 5, 2026Lunch 4Expense-100.00900.00");
    expect(rows[2]).toHaveTextContent("Dec 6, 2026Wrong amountReversal+100.001,000.00");
    expect(rows[3]).toHaveTextContent("Closing balance1,000.00");
    expect(within(table).queryByRole("columnheader", { name: /Book/ })).not.toBeInTheDocument();
  });

  it("adds the book value for a foreign account", async () => {
    nav.reset(`account=${BANK_USD.id}`);
    await setup({ ...STATEMENT, accountId: BANK_USD.id, currency: "USD", lines: [line(4, "10", "10", { functional: "12500", runningFunctional: "12500" })] });
    const table = await screen.findByRole("table", { name: "Statement of Dollars (USD)" });
    expect(within(table).getByRole("columnheader", { name: "Book value (ARS)" })).toBeInTheDocument();
    expect(within(table).getByRole("row", { name: /Lunch 4/ })).toHaveTextContent("+10.0010.00+12,500.0012,500.00");
  });

  it("shows a category only in the functional currency, because its postings mix currencies", async () => {
    nav.reset(`account=${FOOD.id}`);
    await setup({ accountId: FOOD.id, opening: STATEMENT.opening, closing: STATEMENT.closing, lines: [line(4, "7", "7", { functional: "8750", runningFunctional: "8750" })] });
    const table = await screen.findByRole("table", { name: "Statement of Food" });
    expect(within(table).getByRole("row", { name: /Lunch 4/ })).toHaveTextContent("+8,750.008,750.00");
    expect(within(table).queryByText("+7.00")).not.toBeInTheDocument();
  });

  it("says when there were no movements, and still shows the balance", async () => {
    nav.reset(`account=${BANK_ARS.id}`);
    await setup({ ...STATEMENT, lines: [] });
    expect(await screen.findByText("There were no movements in this period.")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Closing balance/ })).toHaveTextContent("1,000.00");
  });
});
