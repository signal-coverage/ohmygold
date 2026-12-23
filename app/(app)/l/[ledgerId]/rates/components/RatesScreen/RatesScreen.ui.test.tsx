import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uuid } from "@/lib/testing/accounts";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, optionsOf, selectTrigger } from "@/lib/testing/user";
import type { RouterOutputs } from "@/lib/trpc/client";
import { RatesScreen } from ".";

type Rate = RouterOutputs["rate"]["list"][number];

const nav = vi.hoisted(() => ({ replace: vi.fn(), query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.replace.mockClear();
  nav.query = "";
});
afterEach(() => void vi.useRealTimers());

const rate = (n: number, over: Partial<Rate> = {}): Rate => ({
  id: uuid(n),
  base: "USD",
  quote: "ARS",
  rate: "1250.500000000000000000",
  effectiveAt: `2026-12-0${n}T13:00:07.123Z`,
  source: "manual",
  sourceType: "MANUAL",
  createdAt: "2026-12-10T00:00:00.000Z",
  ...over,
});
const OLD = rate(1);
const FIXED = rate(2, { rate: "1300", effectiveAt: OLD.effectiveAt, supersedesId: OLD.id });
const BANK = rate(3, { source: "central-bank", sourceType: "IMPORTED", rate: "1400" });

const setup = (rates: Rate[], handlers: ApiHandlers = {}, ledger = {}) => renderInLedger(<RatesScreen />, { "rate.list": () => rates, "rate.add": () => ({ rateId: "x", replayed: false }), ...handlers }, ledger);
async function openForm(name = "Add rate") {
  await userEvent.click(await screen.findByRole("button", { name }));
  return within(await screen.findByRole("dialog"));
}
const save = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Save rate" }));

describe("the rates list", () => {
  it("shows newest first, with source, type and effective time in the ledger's timezone, and marks superseded ones", async () => {
    await setup([OLD, FIXED, BANK]);
    await screen.findByRole("table", { name: "Exchange rates" });
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("1 USD = 1,400 ARS");
    expect(rows[0]).toHaveTextContent("central-bank");
    expect(rows[0]).toHaveTextContent("Imported");
    expect(rows[0]).toHaveTextContent("Dec 3, 2026, 10:00");
    const superseded = rows.filter((row) => within(row).queryByText("Superseded") !== null);
    expect(superseded).toHaveLength(1);
    expect(superseded[0]).toHaveTextContent("1,250.5 ARS");
    expect(within(superseded[0]!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("says when there is none", async () => {
    await setup([]);
    expect(await screen.findByText("No exchange rates yet.")).toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("opens no form for %s, not even from a link", async (_who, ledger) => {
    nav.query = "base=USD&quote=ARS";
    await setup([BANK], {}, ledger);
    for (const button of await screen.findAllByRole("button", { name: /^(Add rate|Correct)/ })) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("adding a rate", () => {
  it("sends the text typed and an id of the client's, the same one when retried", async () => {
    let attempts = 0;
    const { inputsOf } = await setup([], {
      "rate.add": () => {
        if (++attempts === 1) throw new Error("Failed to fetch");
        return { rateId: "x", replayed: false };
      },
    });
    const dialog = await openForm();
    await choose("Currency", "USD");
    await userEvent.type(dialog.getByLabelText("Rate"), "1250.123456789012345678");
    await save(dialog);
    expect(await dialog.findByRole("alert")).toBeInTheDocument();
    await save(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [first, second] = inputsOf("rate.add");
    expect(second).toEqual(first);
    expect(first).toEqual({
      ledgerId: LEDGER_A,
      rateId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      base: "USD",
      quote: "ARS",
      rate: "1250.123456789012345678",
      effectiveAt: "2026-12-23T15:00:00Z",
      source: "manual",
      sourceType: "MANUAL",
    });
    await waitFor(() => expect(inputsOf("rate.list").length).toBeGreaterThan(1));
  });

  it("checks the pair and the rate before sending", async () => {
    const { inputsOf } = await setup([]);
    const dialog = await openForm();
    await userEvent.type(dialog.getByLabelText("Rate"), "0");
    await save(dialog);
    expect(await dialog.findByText("Choose a currency.")).toBeInTheDocument();
    expect(dialog.getByText(/Enter a rate greater than zero/)).toBeInTheDocument();
    await choose("Currency", "ARS");
    await save(dialog);
    expect(await dialog.findByText("Choose two different currencies.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
  });

  it("points to the rate already there for that moment", async () => {
    const there = rate(1, { effectiveAt: "2026-12-23T15:00:00.000Z" });
    const { inputsOf } = await setup([there]);
    const dialog = await openForm();
    await choose("Currency", "USD");
    await userEvent.type(dialog.getByLabelText("Rate"), "1");
    await save(dialog);
    expect(await dialog.findByText("There is already a rate from this source for that moment. Correct that one, or choose another time.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
  });

  it("opens filled in from the link of an operation that needs it, and leaves the link behind when closed", async () => {
    nav.query = "base=USD&quote=ARS&at=2026-12-05T13%3A30%3A00Z";
    await setup([]);
    const dialog = within(await screen.findByRole("dialog"));
    expect(selectTrigger("Currency")).toHaveTextContent("USD");
    expect(selectTrigger("Priced in")).toHaveTextContent("ARS");
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-05");
    expect(dialog.getByLabelText("Time")).toHaveValue("10:30");
    await userEvent.type(dialog.getByLabelText("Rate"), "1200");
    await save(dialog);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/l/${LEDGER_A}/rates`));
  });

  it("ignores what it does not understand in the link", async () => {
    nav.query = "base=NOPE&quote=ARS&at=yesterday";
    await setup([]);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText("Date")).toHaveValue("2026-12-23");
    await save(dialog);
    expect(await dialog.findByText("Choose a currency.")).toBeInTheDocument();
  });
});

describe("correcting a rate", () => {
  it("requires choosing the rate it supersedes, among those in force", async () => {
    const { inputsOf } = await setup([OLD, FIXED, BANK]);
    const dialog = await openForm();
    await userEvent.click(dialog.getByRole("checkbox", { name: "This corrects a rate already in the list" }));
    await userEvent.type(dialog.getByLabelText("Rate"), "1410");
    await save(dialog);
    expect(await dialog.findByText("Choose the rate it corrects.")).toBeInTheDocument();
    expect(inputsOf("rate.add")).toEqual([]);
    expect(await optionsOf("Rate to correct")).toEqual(["1 USD = 1,400 ARS, central-bank, Dec 3, 2026, 10:00", "1 USD = 1,300 ARS, manual, Dec 1, 2026, 10:00"]);
    await choose("Rate to correct", "1 USD = 1,400 ARS, central-bank, Dec 3, 2026, 10:00");
    await save(dialog);
    await waitFor(() => expect(inputsOf("rate.add")).toHaveLength(1));
    // Its own instant, to the millisecond, though the fields show minutes.
    expect(inputsOf("rate.add")[0]).toMatchObject({ base: "USD", quote: "ARS", source: "central-bank", rate: "1410", effectiveAt: BANK.effectiveAt, supersedesId: BANK.id });
  });

  it("starts from a row", async () => {
    const { inputsOf } = await setup([BANK]);
    const dialog = await openForm("Correct 1 USD = 1,400 ARS, central-bank, Dec 3, 2026, 10:00");
    expect(selectTrigger("Rate to correct")).toHaveTextContent("central-bank");
    fireEvent.change(dialog.getByLabelText("Rate"), { target: { value: "1410" } });
    await save(dialog);
    await waitFor(() => expect(inputsOf("rate.add")[0]).toMatchObject({ supersedesId: BANK.id, rate: "1410" }));
  });
});
