import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A, overview } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, selectTrigger } from "@/lib/testing/user";
import { SettingsScreen } from ".";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") }));
afterEach(() => void vi.useRealTimers());

type Ledger = Parameters<typeof overview>[0];

/** A ledger that keeps what the settings write, as the server does. */
async function setup(start: Ledger = {}, handlers: ApiHandlers = {}) {
  let current = overview(start);
  const change = (ledger: Partial<typeof current.ledger>) => void (current = { ...current, ledger: { ...current.ledger, ...ledger } });
  return renderInLedger(<SettingsScreen />, {
    "ledger.overview": () => current,
    "settings.setDisplayCurrency": ({ currency }: { currency: string }) => void (current = { ...current, displayCurrency: currency }),
    "ledger.lockPeriod": ({ date }: { date: string }) => change({ lockedThrough: date }),
    "ledger.reopenPeriod": ({ date }: { date: string }) => change({ lockedThrough: date }),
    "ledger.archive": () => change({ status: "ARCHIVED" }),
    ...handlers,
  });
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const LOCKED = { ledger: { lockedThrough: "2026-11-30" } };
const READERS: [string, Ledger][] = [
  ["a viewer", { role: "VIEWER" }],
  ["an archived ledger", { ledger: { status: "ARCHIVED" } }],
];

describe("display currency", () => {
  it.each([["an owner", {}] as [string, Ledger], ...READERS])("is saved for %s, and what depends on it is read again", async (_who, ledger) => {
    const { inputsOf } = await setup(ledger);
    expect(selectTrigger("Display currency")).toHaveTextContent("ARS");
    await choose("Display currency", "USD");
    await press("Save display currency");
    await waitFor(() => expect(inputsOf("settings.setDisplayCurrency")).toEqual([{ ledgerId: LEDGER_A, currency: "USD" }]));
    await waitFor(() => expect(inputsOf("ledger.overview")).toHaveLength(2));
    // The toasts of earlier tests share one region.
    expect((await screen.findAllByText("Display currency saved.")).length).toBeGreaterThan(0);
  });

  it("shows why it could not be saved", async () => {
    await setup(
      {},
      {
        "settings.setDisplayCurrency": () => {
          throw new Error("Failed to fetch");
        },
      },
    );
    await press("Save display currency");
    expect(await screen.findByText(/server could not be reached/)).toBeInTheDocument();
  });
});

describe("locking a period", () => {
  it("offers only days that have ended and explains that there is no quiet way back", async () => {
    const { inputsOf } = await setup();
    expect(screen.getByText("No period is locked.")).toBeInTheDocument();
    expect(screen.getByText(/It cannot be moved back, except by an owner who reopens the period with a reason that stays in the audit trail\./)).toBeInTheDocument();
    const day = screen.getByLabelText("Lock through");
    expect(day).toHaveAttribute("max", "2026-12-22");
    fireEvent.change(day, { target: { value: "2026-12-23" } });
    await press("Lock period");
    expect(await screen.findByText("Choose a day that has already ended.")).toBeInTheDocument();
    expect(inputsOf("ledger.lockPeriod")).toEqual([]);
    fireEvent.change(day, { target: { value: "2026-12-22" } });
    await press("Lock period");
    await waitFor(() => expect(inputsOf("ledger.lockPeriod")).toEqual([{ ledgerId: LEDGER_A, date: "2026-12-22" }]));
    expect(await screen.findByText("The books are locked through Dec 22, 2026.")).toBeInTheDocument();
    // Yesterday is locked: no other day has ended.
    expect(screen.queryByLabelText("Lock through")).not.toBeInTheDocument();
    expect(screen.getByText("Every day that has ended is locked.")).toBeInTheDocument();
  });

  it("only moves forward", async () => {
    const { inputsOf } = await setup(LOCKED);
    const day = screen.getByLabelText("Lock through");
    expect(day).toHaveAttribute("min", "2026-12-01");
    fireEvent.change(day, { target: { value: "2026-11-30" } });
    await press("Lock period");
    expect(await screen.findByText("Choose a day after Nov 30, 2026, where the lock is now.")).toBeInTheDocument();
    expect(inputsOf("ledger.lockPeriod")).toEqual([]);
  });
});

describe("reopening a period", () => {
  async function openDialog() {
    await press("Reopen a period");
    return within(await screen.findByRole("dialog", { name: "Reopen a period" }));
  }
  const reopen = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Reopen" }));

  it("is not offered when nothing is locked", async () => {
    await setup();
    expect(screen.queryByRole("button", { name: "Reopen a period" })).not.toBeInTheDocument();
  });

  it("requires an earlier day and a reason", async () => {
    const { inputsOf } = await setup(LOCKED);
    const dialog = await openDialog();
    const day = dialog.getByLabelText("Keep locked through");
    fireEvent.change(day, { target: { value: "2026-11-30" } });
    await reopen(dialog);
    expect(await dialog.findByText("Choose a day before Nov 30, 2026, where the lock is now.")).toBeInTheDocument();
    expect(dialog.getByText("Say why it is reopened.")).toBeInTheDocument();
    expect(inputsOf("ledger.reopenPeriod")).toEqual([]);
    fireEvent.change(day, { target: { value: "2026-10-31" } });
    await userEvent.type(dialog.getByLabelText("Reason"), "Missing invoice");
    await reopen(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("ledger.reopenPeriod")).toEqual([{ ledgerId: LEDGER_A, date: "2026-10-31", reason: "Missing invoice" }]);
    expect(await screen.findByText("The books are locked through Oct 31, 2026.")).toBeInTheDocument();
  });

  it("is for owners only, and says so", async () => {
    await setup({ role: "EDITOR", ...LOCKED });
    const button = screen.getByRole("button", { name: "Reopen a period" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Only an owner can reopen a period.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lock period" })).not.toHaveAttribute("aria-disabled");
  });
});

describe("archiving", () => {
  async function openDialog() {
    await press("Archive this ledger");
    return within(await screen.findByRole("dialog", { name: "Archive Personal" }));
  }
  const archive = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Archive forever" }));

  it("needs the name of the ledger typed, and leaves it read-only", async () => {
    const { inputsOf } = await setup();
    const dialog = await openDialog();
    expect(dialog.getByText(/cannot be undone/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Name of the ledger"), "personal");
    await archive(dialog);
    expect(await dialog.findByText('Type "Personal", exactly as it is written.')).toBeInTheDocument();
    expect(inputsOf("ledger.archive")).toEqual([]);
    await userEvent.clear(dialog.getByLabelText("Name of the ledger"));
    await userEvent.type(dialog.getByLabelText("Name of the ledger"), "Personal");
    await archive(dialog);
    await waitFor(() => expect(inputsOf("ledger.archive")).toEqual([{ ledgerId: LEDGER_A }]));
    expect(await screen.findByText("This ledger is archived")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    for (const name of ["Archive this ledger", "Lock period"]) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
  });

  it("stays open with the reason when the server refuses", async () => {
    await setup(
      {},
      {
        "ledger.archive": () => {
          throw apiError("only an OWNER can archive a ledger", { code: "FORBIDDEN" });
        },
      },
    );
    const dialog = await openDialog();
    await userEvent.type(dialog.getByLabelText("Name of the ledger"), "Personal");
    await archive(dialog);
    expect(await dialog.findByText("only an OWNER can archive a ledger")).toBeInTheDocument();
  });

  it("is for owners only", async () => {
    await setup({ role: "EDITOR" });
    expect(screen.getByRole("button", { name: "Archive this ledger" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Only an owner can archive a ledger.")).toBeInTheDocument();
  });
});

describe("who can only read", () => {
  it.each(READERS)("cannot lock, reopen or archive: %s", async (_who, ledger) => {
    const { calls } = await setup({ ...ledger, ledger: { ...ledger?.ledger, ...LOCKED.ledger } });
    fireEvent.change(screen.getByLabelText("Lock through"), { target: { value: "2026-12-01" } });
    fireEvent.submit(screen.getByRole("form", { name: "Lock a period" }));
    for (const name of ["Lock period", "Reopen a period", "Archive this ledger"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.map((call) => call.path)).toEqual(["ledger.overview"]);
  });
});
