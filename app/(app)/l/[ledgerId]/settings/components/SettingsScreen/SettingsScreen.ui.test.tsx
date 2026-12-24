import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A, overview } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, selectTrigger, typeDate } from "@/lib/testing/user";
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
    expect(selectTrigger("Moneda de visualización")).toHaveTextContent("ARS");
    await choose("Moneda de visualización", "USD");
    await press("Guardar moneda de visualización");
    await waitFor(() => expect(inputsOf("settings.setDisplayCurrency")).toEqual([{ ledgerId: LEDGER_A, currency: "USD" }]));
    await waitFor(() => expect(inputsOf("ledger.overview")).toHaveLength(2));
    // The toasts of earlier tests share one region.
    expect((await screen.findAllByText("Moneda de visualización guardada.")).length).toBeGreaterThan(0);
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
    await press("Guardar moneda de visualización");
    expect(await screen.findByText(/No se pudo conectar con el servidor/)).toBeInTheDocument();
  });
});

const openCalendar = (label: string) => userEvent.click(within(screen.getByRole("group", { name: label })).getByRole("button", { name: /Calendario/ }));
/** A day of the open calendar, by its number and month. */
const calendarDay = (day: string) => screen.getByRole("button", { name: new RegExp(`, ${day} de \\d{4}`) });

describe("locking a period", () => {
  it("offers only days that have ended and explains that there is no quiet way back", async () => {
    const { inputsOf } = await setup();
    expect(screen.getByText("No hay ningún período bloqueado.")).toBeInTheDocument();
    expect(screen.getByText(/No se puede retroceder, salvo que un propietario reabra el período con un motivo que queda en el registro de auditoría\./)).toBeInTheDocument();
    await openCalendar("Bloquear hasta");
    expect(calendarDay("22 de diciembre")).not.toHaveAttribute("aria-disabled");
    expect(calendarDay("23 de diciembre")).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");
    await typeDate("Bloquear hasta", "2026-12-23");
    await press("Bloquear período");
    expect(await screen.findByText("Elija un día que ya haya terminado.")).toBeInTheDocument();
    expect(inputsOf("ledger.lockPeriod")).toEqual([]);
    await typeDate("Bloquear hasta", "2026-12-22");
    await press("Bloquear período");
    await waitFor(() => expect(inputsOf("ledger.lockPeriod")).toEqual([{ ledgerId: LEDGER_A, date: "2026-12-22" }]));
    expect(await screen.findByText("La contabilidad está bloqueada hasta el 22 dic 2026.")).toBeInTheDocument();
    // Yesterday is locked: no other day has ended.
    expect(screen.queryByRole("group", { name: "Bloquear hasta" })).not.toBeInTheDocument();
    expect(screen.getByText("Todos los días terminados están bloqueados.")).toBeInTheDocument();
  });

  it("only moves forward", async () => {
    const { inputsOf } = await setup(LOCKED);
    await openCalendar("Bloquear hasta");
    expect(calendarDay("30 de noviembre")).toHaveAttribute("aria-disabled", "true");
    expect(calendarDay("1 de diciembre")).not.toHaveAttribute("aria-disabled");
    await userEvent.keyboard("{Escape}");
    await typeDate("Bloquear hasta", "2026-11-30");
    await press("Bloquear período");
    expect(await screen.findByText("Elija un día posterior al 30 nov 2026, donde está el bloqueo ahora.")).toBeInTheDocument();
    expect(inputsOf("ledger.lockPeriod")).toEqual([]);
  });
});

describe("reopening a period", () => {
  async function openDialog() {
    await press("Reabrir un período");
    return within(await screen.findByRole("dialog", { name: "Reabrir un período" }));
  }
  const reopen = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Reabrir" }));

  it("is not offered when nothing is locked", async () => {
    await setup();
    expect(screen.queryByRole("button", { name: "Reabrir un período" })).not.toBeInTheDocument();
  });

  it("requires an earlier day and a reason", async () => {
    const { inputsOf } = await setup(LOCKED);
    const dialog = await openDialog();
    await typeDate("Mantener bloqueado hasta", "2026-11-30", dialog);
    await reopen(dialog);
    expect(await dialog.findByText("Elija un día anterior al 30 nov 2026, donde está el bloqueo ahora.")).toBeInTheDocument();
    expect(dialog.getByText("Indique por qué se reabre.")).toBeInTheDocument();
    expect(inputsOf("ledger.reopenPeriod")).toEqual([]);
    await typeDate("Mantener bloqueado hasta", "2026-10-31", dialog);
    await userEvent.type(dialog.getByLabelText("Motivo"), "Missing invoice");
    await reopen(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("ledger.reopenPeriod")).toEqual([{ ledgerId: LEDGER_A, date: "2026-10-31", reason: "Missing invoice" }]);
    expect(await screen.findByText("La contabilidad está bloqueada hasta el 31 oct 2026.")).toBeInTheDocument();
  });

  it("is for owners only, and says so", async () => {
    await setup({ role: "EDITOR", ...LOCKED });
    const button = screen.getByRole("button", { name: "Reabrir un período" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Solo un propietario puede reabrir un período.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bloquear período" })).not.toHaveAttribute("aria-disabled");
  });
});

describe("archiving", () => {
  async function openDialog() {
    await press("Archivar este libro");
    return within(await screen.findByRole("dialog", { name: "Archivar Personal" }));
  }
  const archive = (dialog: ReturnType<typeof within>) => userEvent.click(dialog.getByRole("button", { name: "Archivar para siempre" }));

  it("needs the name of the ledger typed, and leaves it read-only", async () => {
    const { inputsOf } = await setup();
    const dialog = await openDialog();
    expect(dialog.getByText(/No se puede deshacer/)).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Nombre del libro"), "personal");
    await archive(dialog);
    expect(await dialog.findByText('Escriba "Personal", exactamente como está escrito.')).toBeInTheDocument();
    expect(inputsOf("ledger.archive")).toEqual([]);
    await userEvent.clear(dialog.getByLabelText("Nombre del libro"));
    await userEvent.type(dialog.getByLabelText("Nombre del libro"), "Personal");
    await archive(dialog);
    await waitFor(() => expect(inputsOf("ledger.archive")).toEqual([{ ledgerId: LEDGER_A }]));
    expect(await screen.findByText("Este libro está archivado")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    for (const name of ["Archivar este libro", "Bloquear período"]) expect(screen.getByRole("button", { name })).toHaveAttribute("aria-disabled", "true");
  });

  it("stays open with the reason when the server refuses", async () => {
    await setup(
      {},
      {
        "ledger.archive": () => {
          throw apiError("only an OWNER can archivar un libro", { code: "FORBIDDEN" });
        },
      },
    );
    const dialog = await openDialog();
    await userEvent.type(dialog.getByLabelText("Nombre del libro"), "Personal");
    await archive(dialog);
    expect(await dialog.findByText("only an OWNER can archivar un libro")).toBeInTheDocument();
  });

  it("is for owners only", async () => {
    await setup({ role: "EDITOR" });
    expect(screen.getByRole("button", { name: "Archivar este libro" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Solo un propietario puede archivar un libro.")).toBeInTheDocument();
  });
});

describe("who can only read", () => {
  it.each(READERS)("cannot lock, reopen or archive: %s", async (_who, ledger) => {
    const { calls } = await setup({ ...ledger, ledger: { ...ledger?.ledger, ...LOCKED.ledger } });
    await typeDate("Bloquear hasta", "2026-12-01");
    fireEvent.submit(screen.getByRole("form", { name: "Bloquear un período" }));
    for (const name of ["Bloquear período", "Reabrir un período", "Archivar este libro"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.map((call) => call.path)).toEqual(["ledger.overview"]);
  });
});
