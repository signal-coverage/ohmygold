import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, BANK_ARS, BANK_EUR, BANK_USD, CASH_ARS, CLEARING_EUR, CLEARING_USD, FEES, FOOD, UNRECONCILED } from "@/lib/testing/accounts";
import { entry, posting, reversalOf, type TestEntry } from "@/lib/testing/journal";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, selectTrigger } from "@/lib/testing/user";
import { JournalScreen } from ".";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") }));
afterEach(() => void vi.useRealTimers());

const setup = (items: TestEntry[], handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(<JournalScreen />, { "account.list": () => ACCOUNTS, "operation.journal": () => ({ items }), ...handlers }, ledger);
const rowOf = async (text: string) => (await screen.findByText(text)).closest("tr")!;
const reject = (appCode: string, message = "raw") => () => {
  throw apiError(message, { code: "UNPROCESSABLE_CONTENT", appCode });
};
async function openDialog(action: "Reverse" | "Correct", description: string) {
  await userEvent.click(await screen.findByRole("button", { name: `${action} ${description}` }));
  return within(await screen.findByRole("dialog"));
}

describe("the journal", () => {
  it("lists operations as they come, newest first, with every movement and its sign", async () => {
    await setup([entry(2), entry(1)]);
    await screen.findByText("Lunch 2");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByText(/^Lunch/).textContent)).toEqual(["Lunch 2", "Lunch 1"]);
    expect(rows[0]).toHaveTextContent("Food");
    expect(rows[0]).toHaveTextContent("+100.00 ARS");
    expect(rows[0]).toHaveTextContent("-100.00 ARS");
    expect(rows[0]).toHaveTextContent("Dec 1, 2026, 10:00");
  });

  it("loads the next page on demand, after the rows it has", async () => {
    const { inputsOf } = await setup([], {
      "operation.journal": ({ cursor }: { cursor?: string }) => (cursor === undefined ? { items: [entry(2)], nextCursor: "2" } : { items: [entry(1)] }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    await screen.findByText("Lunch 1");
    expect(screen.getByText("Lunch 2")).toBeInTheDocument();
    expect(inputsOf("operation.journal")[1]).toMatchObject({ cursor: "2" });
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("marks a reversed operation and links it with its reversal, which has its own row", async () => {
    const original = entry(1);
    const mirror = reversalOf(original, 2);
    await setup([mirror, original]);
    const row = await rowOf("Lunch 1");
    expect(within(row).getByText("Reversed")).toBeInTheDocument();
    const toMirror = within(row).getByRole("link", { name: "See its reversal" });
    expect(document.querySelector(toMirror.getAttribute("href")!)).toHaveTextContent("Wrong amount");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
    const mirrorRow = await rowOf("Wrong amount");
    const toOriginal = within(mirrorRow).getByRole("link", { name: "See the operation it reverses" });
    expect(document.querySelector(toOriginal.getAttribute("href")!)).toHaveTextContent("Lunch 1");
    expect(within(mirrorRow).queryByRole("button")).not.toBeInTheDocument();
  });

  it("does not link to a row that is not loaded", async () => {
    await setup([reversalOf(entry(1), 2)]);
    const row = await rowOf("Wrong amount");
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(row).toHaveTextContent("Reverses an earlier operation");
  });

  it("marks what is dated in the future", async () => {
    await setup([entry(2, { effectiveAt: "2027-01-10T13:00:00.000Z" }), entry(1)]);
    expect(within(await rowOf("Lunch 2")).getByText("Future")).toBeInTheDocument();
    expect(within(await rowOf("Lunch 1")).queryByText("Future")).not.toBeInTheDocument();
  });

  it("filters by account and dates", async () => {
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByText("Lunch 1");
    await choose("Account", "Cash (ARS)");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });
    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toMatchObject({ ledgerId: LEDGER_A, accountId: CASH_ARS.id, from: "2026-12-01" }));
  });

  it("does not apply an end before the start", async () => {
    const { inputsOf } = await setup([entry(1)]);
    fireEvent.change(await screen.findByLabelText("From"), { target: { value: "2026-12-10" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-01" } });
    expect(await screen.findByText("This is before the start, so it is not applied.")).toBeInTheDocument();
    expect(inputsOf("operation.journal").every((input) => input.to === undefined)).toBe(true);
  });

  it.each(["0002-01-01", "20266-01-01"])("survives a year still being typed (%s) without applying it", async (date) => {
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByText("Lunch 1");
    const before = inputsOf("operation.journal").length;
    for (const label of ["To", "From"]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: date } });
      expect(screen.getByLabelText(label)).toHaveValue(date);
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription("Enter a date from the year 1900 on. Until then it is not applied.");
    }
    expect(await screen.findByText("Lunch 1")).toBeInTheDocument();
    expect(inputsOf("operation.journal")).toHaveLength(before);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-31" } });
    await waitFor(() => expect(inputsOf("operation.journal").some((input) => input.to === "2026-12-31")).toBe(true));
    expect(inputsOf("operation.journal").every((input) => input.from !== date)).toBe(true);
  });

  it("offers only years of four digits", async () => {
    await setup([entry(1)]);
    for (const label of ["From", "To"]) {
      expect(await screen.findByLabelText(label)).toHaveAttribute("min", "1900-01-01");
      expect(screen.getByLabelText(label)).toHaveAttribute("max", "9999-12-31");
    }
  });

  it("knows an operation was reversed after the last day of the filter", async () => {
    const original = entry(1);
    const later = [reversalOf(entry(5), 6), reversalOf(original, 2)];
    await setup([], {
      "operation.journal": ({ from, cursor }: { from?: string; cursor?: string }) => {
        if (from !== "2026-12-02") return { items: [original] };
        return cursor === undefined ? { items: [later[0]], nextCursor: "6" } : { items: [later[1]] };
      },
    });
    await screen.findByText("Lunch 1");
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-01" } });
    expect(await within(await rowOf("Lunch 1")).findByText("Reversed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reverse Lunch 1" })).not.toBeInTheDocument();
  });

  it("says when there is nothing", async () => {
    await setup([]);
    expect(await screen.findByText("Nothing has been recorded yet.")).toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("opens no dialog for %s, by mouse or keyboard", async (_who, ledger) => {
    await setup([entry(1)], {}, ledger);
    for (const action of ["Reverse", "Correct"]) {
      const button = await screen.findByRole("button", { name: `${action} Lunch 1` });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });
});

describe("reversing", () => {
  it("requires a reason and is dated today by leaving the date to the server", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.reverse": () => ({ reversalOperationId: "r", entryId: "e", seq: 2, replayed: false }) });
    const dialog = await openDialog("Reverse", "Lunch 1");
    await userEvent.click(dialog.getByRole("button", { name: "Reverse operation" }));
    expect(await dialog.findByText("Say why it is reversed.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Reason"), "Wrong amount");
    const before = inputsOf("operation.journal").length;
    await userEvent.click(dialog.getByRole("button", { name: "Reverse operation" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("operation.reverse")).toEqual([{ ledgerId: LEDGER_A, operationId: entry(1).operationId, reason: "Wrong amount", idempotencyKey: expect.any(String) }]);
    await waitFor(() => expect(inputsOf("operation.journal").length).toBeGreaterThan(before));
  });

  it("offers an earlier date, starting at the operation's own", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.reverse": () => ({}) });
    const dialog = await openDialog("Reverse", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("Reason"), "Wrong");
    await userEvent.click(dialog.getByRole("checkbox", { name: "Date it earlier than today" }));
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-01");
    fireEvent.change(dialog.getByLabelText("Date"), { target: { value: "2026-11-30" } });
    await userEvent.click(dialog.getByRole("button", { name: "Reverse operation" }));
    expect(await dialog.findByText("Choose a time from the operation's own, Dec 1, 2026, 10:00, up to now.")).toBeInTheDocument();
    fireEvent.change(dialog.getByLabelText("Date"), { target: { value: "2026-12-05" } });
    await userEvent.click(dialog.getByRole("button", { name: "Reverse operation" }));
    await waitFor(() => expect(inputsOf("operation.reverse")).toHaveLength(1));
    expect(inputsOf("operation.reverse")[0]).toMatchObject({ effectiveAt: "2026-12-05T13:00:00Z" });
  });

  it("offers no earlier date when every earlier day is locked", async () => {
    await setup([entry(1)], {}, { ledger: { lockedThrough: "2026-12-22" } });
    const dialog = await openDialog("Reverse", "Lunch 1");
    expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(dialog.getByText(/dated today/)).toBeInTheDocument();
  });

  it.each([
    ["LOT_IN_USE", /A later operation already used the money/],
    ["PERIOD_LOCKED", /locked period/],
  ])("explains %s and keeps the reason typed", async (code, expected) => {
    await setup([entry(1)], { "operation.reverse": reject(code) });
    const dialog = await openDialog("Reverse", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("Reason"), "Wrong{Enter}");
    expect(await dialog.findByRole("alert")).toHaveTextContent(expected);
    expect(dialog.getByLabelText("Reason")).toHaveValue("Wrong");
  });
});

describe("correcting", () => {
  it("opens the operation form filled in and sends the replacement", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.correct": () => ({ reversalOperationId: "r", operationId: "n", replayed: false }) });
    const dialog = await openDialog("Correct", "Lunch 1");
    expect(selectTrigger("Paid from")).toHaveTextContent("Bank (ARS)");
    expect(selectTrigger("Category")).toHaveTextContent("Food");
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-01");
    const amount = dialog.getByLabelText("Amount (ARS)");
    expect(amount).toHaveValue("100");
    await userEvent.clear(amount);
    await userEvent.type(amount, "90");
    await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
    expect(await dialog.findByText("Say what was wrong.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Why is it corrected?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("operation.correct")).toEqual([
      {
        ledgerId: LEDGER_A,
        operationId: entry(1).operationId,
        reason: "Typo",
        redateIfLocked: false,
        replacement: {
          type: "EXPENSE",
          idempotencyKey: expect.any(String),
          effectiveAt: "2026-12-01T13:00:00.000Z",
          description: "Lunch 1",
          assetAccountId: BANK_ARS.id,
          lines: [{ accountId: FOOD.id, amount: { currency: "ARS", amount: "90" } }],
        },
      },
    ]);
  });

  it("can move the replacement out of a locked period, when asked to", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.correct": () => ({}) }, { ledger: { lockedThrough: "2026-12-15" } });
    const dialog = await openDialog("Correct", "Lunch 1");
    const redate = dialog.getByRole("checkbox", { name: "If its date is locked, move it to the first open day, Dec 16, 2026" });
    expect(redate).not.toBeChecked();
    await userEvent.click(redate);
    await userEvent.type(dialog.getByLabelText("Why is it corrected?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
    await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
    expect(inputsOf("operation.correct")[0]).toMatchObject({ redateIfLocked: true });
  });

  it("explains a locked period and lots in use", async () => {
    const answers = [reject("PERIOD_LOCKED", "2026-12-01 is on or before the lock date 2026-12-15"), reject("LOT_IN_USE")];
    await setup([entry(1)], { "operation.correct": () => answers.shift()!() });
    const dialog = await openDialog("Correct", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("Why is it corrected?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("on or before the lock date 2026-12-15");
    await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
    await waitFor(() => expect(dialog.getByRole("alert")).toHaveTextContent("Reverse that later operation first"));
  });

  it("asks again for the reason of an adjustment, which the journal does not show", async () => {
    await setup([entry(1, { type: "ADJUSTMENT", postings: [posting(CASH_ARS, "-5"), posting(UNRECONCILED, "5")] })]);
    const dialog = await openDialog("Correct", "Lunch 1");
    expect(selectTrigger("The balance should go")).toHaveTextContent("Down");
    expect(dialog.getByLabelText("Reason")).toHaveValue("");
    expect(dialog.getByText(/does not show the original reason/)).toBeInTheDocument();
  });

  describe("a conversion between two foreign currencies", () => {
    const swap = entry(1, {
      type: "CONVERSION",
      postings: [
        posting(BANK_USD, "-4", { functionalAmount: "-5000" }),
        posting(CLEARING_USD, "4", { functionalAmount: "5000" }),
        posting(CLEARING_EUR, "-3.9", { functionalAmount: "-5000" }),
        posting(BANK_EUR, "3.9", { functionalAmount: "5000" }),
      ],
    });
    const currencies = (["ARS", "USD", "EUR"] as const).map((code) => ({ code, kind: "FIAT" as const, scale: 2 }));
    async function correctAmounts() {
      const { inputsOf } = await setup([swap], { "operation.correct": () => ({}) }, { currencies });
      const dialog = await openDialog("Correct", "Lunch 1");
      fireEvent.change(dialog.getByLabelText("You give (USD)"), { target: { value: "40" } });
      fireEvent.change(dialog.getByLabelText("You get (EUR)"), { target: { value: "39" } });
      await userEvent.type(dialog.getByLabelText("Why is it corrected?"), "Typo");
      return { dialog, sent: () => inputsOf("operation.correct")[0]!.replacement };
    }

    it("leaves its value empty and sends none, so new amounts are not given the old value", async () => {
      const { dialog, sent } = await correctAmounts();
      expect(dialog.getByLabelText("What it was worth (ARS)")).toHaveValue("");
      expect(dialog.getByText(/^Originally valued at/)).toHaveTextContent(
        "Originally valued at 5,000.00 ARS (taken from the books). Enter a value only if you want to state it; otherwise the table rate is used.",
      );
      await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
      await waitFor(() => expect(sent).not.toThrow());
      expect(sent()).toMatchObject({ from: { currency: "USD", amount: "40" }, to: { currency: "EUR", amount: "39" } });
      expect(sent()).not.toHaveProperty("executedFunctional");
    });

    it("states the original value when asked to", async () => {
      const { dialog, sent } = await correctAmounts();
      await userEvent.click(dialog.getByRole("button", { name: "Use the original value" }));
      expect(dialog.getByLabelText("What it was worth (ARS)")).toHaveValue("5000");
      await userEvent.click(dialog.getByRole("button", { name: "Save correction" }));
      await waitFor(() => expect(sent).not.toThrow());
      expect(sent()).toMatchObject({ executedFunctional: { currency: "ARS", amount: "5000" } });
    });
  });

  it("says when an operation has more lines than the form can hold", async () => {
    await setup([entry(1, { postings: [posting(FOOD, "60"), posting(FEES, "40"), posting(BANK_ARS, "-100")] })]);
    const dialog = await openDialog("Correct", "Lunch 1");
    expect(dialog.getByText(/several categories/)).toBeInTheDocument();
    expect(dialog.queryByRole("form")).not.toBeInTheDocument();
  });
});
