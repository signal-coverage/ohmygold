import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { TOAST_API } from "@/components/ui/Toast/hooks";
import { ACCOUNTS, BANK_ARS, BANK_EUR, BANK_USD, CASH_ARS, CLEARING_ARS, CLEARING_EUR, CLEARING_USD, EARNINGS, FOOD, SPENDING, UNRECONCILED, account } from "@/lib/testing/accounts";
import { CATEGORIES, EXCHANGE, GROCERIES, PHARMACY, SAVING } from "@/lib/testing/categories";
import { entry, HEALTH_CATEGORY, posting, reversalOf, type TestEntry } from "@/lib/testing/journal";
import { LEDGER_A } from "@/lib/testing/ledgers";
import { nav } from "@/lib/testing/navigation";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import { apiError, type ApiHandlers } from "@/lib/testing/renderWithApi";
import { choose, dateValue, fieldBox, optionsOf, quickUser, selectTrigger, typeDate } from "@/lib/testing/user";
import { JournalScreen } from ".";

vi.mock("next/navigation", async () => (await import("@/lib/testing/navigation")).navigationMock("/l/x/journal"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T15:00:00Z") });
  nav.reset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const setup = (items: TestEntry[], handlers: ApiHandlers = {}, ledger = {}) =>
  renderInLedger(<JournalScreen />, { "account.list": () => ACCOUNTS, "category.list": () => CATEGORIES, "operation.journal": () => ({ items }), ...handlers }, ledger);
/** An expense of 100 ARS as it is recorded now: on the "Gastos" account, under the "Pharmacy" category. */
const spent = (over: Partial<TestEntry> = {}) => entry(1, { category: HEALTH_CATEGORY, postings: [posting(SPENDING, "100"), posting(BANK_ARS, "-100")], ...over });
const rowOf = async (text: string) => (await screen.findByText(text)).closest("tr")!;
const reject = (appCode: string, message = "raw") => () => {
  throw apiError(message, { code: "UNPROCESSABLE_CONTENT", appCode });
};
async function openDialog(action: "Anular" | "Corregir", description: string) {
  await userEvent.click(await screen.findByRole("button", { name: `${action} ${description}` }));
  return within(await screen.findByRole("dialog"));
}

describe("the journal", () => {
  it("is called Movimientos and links to Nueva operación", async () => {
    await setup([entry(1)]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Movimientos");
    expect(screen.getByRole("link", { name: "Nueva operación" })).toHaveAttribute("href", `/l/${LEDGER_A}/operations/new`);
  });

  it("says nothing is erased, without denying that a movement can be edited", async () => {
    await setup([entry(1)]);
    expect(screen.getByText("Todo lo registrado, de lo más nuevo a lo más antiguo. Nada se borra: si algo se corrige o se edita, el original queda en el historial.")).toBeInTheDocument();
    expect(screen.queryByText(/nada se edita/i)).not.toBeInTheDocument();
  });

  it("lists operations as they come, newest first, with every movement and its sign", async () => {
    await setup([entry(2), entry(1)]);
    await screen.findByText("Lunch 2");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getByText(/^Lunch/).textContent)).toEqual(["Lunch 2", "Lunch 1"]);
    expect(rows[0]).toHaveTextContent("Food");
    expect(rows[0]).toHaveTextContent("+100,00 ARS");
    expect(rows[0]).toHaveTextContent("-100,00 ARS");
    expect(rows[0]).toHaveTextContent("1 dic 2026, 13:00");
  });

  it("shows both amounts of a conversion and the rate they stand for", async () => {
    await setup([
      entry(1, {
        type: "CONVERSION",
        category: EXCHANGE,
        postings: [posting(BANK_ARS, "-125000"), posting(CLEARING_ARS, "125000"), posting(CLEARING_USD, "-100"), posting(BANK_USD, "100")],
        conversion: { from: { currency: "ARS", amount: "125000" }, to: { currency: "USD", amount: "100" } },
      }),
    ]);
    const row = await rowOf("Lunch 1");
    expect(row).toHaveTextContent("-125.000,00 ARS");
    expect(row).toHaveTextContent("+100,00 USD");
    expect(within(row).getByRole("rowheader")).toHaveTextContent("1 USD = 1.250 ARS");
  });

  it("gives no value to any movement, in whatever currency", async () => {
    await setup([entry(1, { postings: [posting(SPENDING, "5", { currency: "USD" }), posting(BANK_USD, "-5")] })]);
    const row = await rowOf("Lunch 1");
    expect(row).toHaveTextContent("-5,00 USD");
    expect(row).not.toHaveTextContent("=");
  });

  it("shows the category, and uses it as title without note", async () => {
    await setup([entry(2, { category: HEALTH_CATEGORY }), entry(1, { description: "", category: HEALTH_CATEGORY })]);
    const noted = await rowOf("Lunch 2");
    expect(within(noted).getByText("Pharmacy")).toBeInTheDocument();
    expect(noted.querySelector('[aria-hidden="true"].bg-sky-500\\/15')).toBeInTheDocument();

    // Titled by the category, it does not say it a second time.
    const unnoted = screen.getAllByRole("row")[2]!;
    expect(within(unnoted).getAllByText("Pharmacy")).toHaveLength(1);
    expect(within(unnoted).getByRole("rowheader")).toHaveTextContent(/^PharmacyGasto, /);

    const reversing = await openDialog("Anular", "Pharmacy");
    expect(reversing.getByRole("heading", { name: "Anular Pharmacy" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const correcting = await openDialog("Corregir", "Pharmacy");
    expect(correcting.getByRole("heading", { name: "Corregir Pharmacy" })).toBeInTheDocument();
  });

  // Only what was recorded before the category was required has neither.
  it("never leaves a movement without note and without category untitled", async () => {
    await setup([entry(1, { description: "" })]);
    expect(within(await rowOf("Sin categoría")).getByRole("rowheader")).toHaveTextContent("Sin categoría");
    expect((await openDialog("Anular", "Sin categoría")).getByRole("heading", { name: "Anular Sin categoría" })).toBeInTheDocument();
  });

  it.each([
    ["Anular", "Motivo", "Anular operación", "Se anuló Pharmacy."],
    ["Corregir", "¿Por qué se corrige?", "Guardar corrección", "Se corrigió Pharmacy."],
  ] as const)("names a movement without note by its category after %s", async (action, reason, submit, message) => {
    const success = vi.spyOn(TOAST_API, "success");
    await setup([spent({ description: "" })], { "operation.reverse": () => ({}), "operation.correct": () => ({}) });
    const dialog = await openDialog(action, "Pharmacy");
    // The message names the movement as it was, not by the note just typed.
    if (action === "Corregir") await userEvent.type(dialog.getByRole("textbox", { name: /^Nota/ }), "New note");
    await userEvent.type(dialog.getByLabelText(reason), "Wrong");
    await userEvent.click(dialog.getByRole("button", { name: submit }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(message));
  });

  it("loads the next page on demand, after the rows it has", async () => {
    const { inputsOf } = await setup([], {
      "operation.journal": ({ cursor }: { cursor?: string }) => (cursor === undefined ? { items: [entry(2)], nextCursor: "2" } : { items: [entry(1)] }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Cargar más" }));
    await screen.findByText("Lunch 1");
    expect(screen.getByText("Lunch 2")).toBeInTheDocument();
    expect(inputsOf("operation.journal")[1]).toMatchObject({ cursor: "2" });
    expect(screen.queryByRole("button", { name: "Cargar más" })).not.toBeInTheDocument();
  });

  it("marks a reversed operation and links it with its reversal, which has its own row", async () => {
    const original = entry(1);
    const mirror = reversalOf(original, 2);
    await setup([mirror, original]);
    const row = await rowOf("Lunch 1");
    expect(within(row).getByText("Anulada")).toBeInTheDocument();
    const toMirror = within(row).getByRole("link", { name: "Ver su anulación" });
    expect(document.querySelector(toMirror.getAttribute("href")!)).toHaveTextContent("Wrong amount");
    expect(within(row).queryByRole("button")).not.toBeInTheDocument();
    const mirrorRow = await rowOf("Wrong amount");
    const toOriginal = within(mirrorRow).getByRole("link", { name: "Ver la operación que anula" });
    expect(document.querySelector(toOriginal.getAttribute("href")!)).toHaveTextContent("Lunch 1");
    expect(within(mirrorRow).queryByRole("button")).not.toBeInTheDocument();
  });

  it("does not link to a row that is not loaded", async () => {
    await setup([reversalOf(entry(1), 2)]);
    const row = await rowOf("Wrong amount");
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
    expect(row).toHaveTextContent("Anula una operación anterior");
  });

  it("marks what is dated in the future", async () => {
    await setup([entry(2, { effectiveAt: "2027-01-10T13:00:00.000Z" }), entry(1)]);
    expect(within(await rowOf("Lunch 2")).getByText("Futura")).toBeInTheDocument();
    expect(within(await rowOf("Lunch 1")).queryByText("Futura")).not.toBeInTheDocument();
  });

  it("filters by account and dates", async () => {
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByText("Lunch 1");
    await choose("Cuenta", "Cash (ARS)");
    await typeDate("Desde", "2026-12-01");
    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toMatchObject({ ledgerId: LEDGER_A, accountId: CASH_ARS.id, from: "2026-12-01" }));
  });

  it("does not apply an end before the start", async () => {
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByRole("group", { name: "Desde" });
    await typeDate("Desde", "2026-12-10");
    await typeDate("Hasta", "2026-12-01");
    expect(await screen.findByText("Es anterior al inicio, así que no se aplica.")).toBeInTheDocument();
    expect(inputsOf("operation.journal").every((input) => input.to === undefined)).toBe(true);
  });

  it("survives a year still being typed without applying it", async () => {
    const date = "0002-01-01";
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByText("Lunch 1");
    const before = inputsOf("operation.journal").length;
    for (const label of ["Hasta", "Desde"]) {
      await typeDate(label, date);
      expect(dateValue(label)).toBe(date);
      expect(fieldBox(label)).toHaveAccessibleDescription(/Ingrese una fecha a partir del año 1900\. Hasta entonces no se aplica\./);
    }
    expect(await screen.findByText("Lunch 1")).toBeInTheDocument();
    expect(inputsOf("operation.journal")).toHaveLength(before);
    await typeDate("Hasta", "2026-12-31");
    await waitFor(() => expect(inputsOf("operation.journal").some((input) => input.to === "2026-12-31")).toBe(true));
    expect(inputsOf("operation.journal").every((input) => input.from !== date)).toBe(true);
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
    await typeDate("Hasta", "2026-12-01");
    expect(await within(await rowOf("Lunch 1")).findByText("Anulada")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Anular Lunch 1" })).not.toBeInTheDocument();
  });

  it("says when there is nothing", async () => {
    await setup([]);
    expect(await screen.findByText("Todavía no se registró nada.")).toBeInTheDocument();
  });

  it.each([
    ["a viewer", { role: "VIEWER" as const }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" as const } }],
  ])("opens no dialog for %s, by mouse or keyboard", async (_who, ledger) => {
    await setup([entry(1)], {}, ledger);
    for (const action of ["Anular", "Corregir", "Cambiar categoría de"]) {
      const button = await screen.findByRole("button", { name: `${action} Lunch 1` });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });
});

describe("the movements of one category", () => {
  const address = `category=${PHARMACY.id}`;
  const banner = "Solo los movimientos vigentes de «Pharmacy».";
  const letGo = () => quickUser().click(screen.getByRole("button", { name: "Quitar filtro" }));
  /** All that is asked: `direction` is what the infinite query adds. */
  const asked = (filters: object) => ({ ledgerId: LEDGER_A, direction: "forward", ...filters });
  const byCategory = ({ categoryId }: { categoryId?: string }) => ({ items: categoryId === undefined ? [entry(2), entry(1)] : [spent()] });

  it("shows the movements of the category in the address, and lets the filter go", async () => {
    nav.reset(address);
    const { inputsOf } = await setup([], { "operation.journal": byCategory });
    expect(await screen.findByText(banner)).toBeInTheDocument();
    await screen.findByText("Lunch 1");
    expect(screen.queryByText("Lunch 2")).not.toBeInTheDocument();
    expect(inputsOf("operation.journal")).toEqual([asked({ categoryId: PHARMACY.id })]);

    await letGo();
    expect(await screen.findByText("Lunch 2")).toBeInTheDocument();
    expect(nav.replace).toHaveBeenCalledWith(`/l/${LEDGER_A}/journal`);
    expect(screen.queryByText(banner)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Quitar filtro" })).not.toBeInTheDocument();
  });

  it("keeps the category on every page", async () => {
    nav.reset(address);
    const { inputsOf } = await setup([], {
      "operation.journal": ({ cursor }: { cursor?: string }) => (cursor === undefined ? { items: [spent({ ...entry(2), category: HEALTH_CATEGORY })], nextCursor: "2" } : { items: [spent()] }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Cargar más" }));
    await screen.findByText("Lunch 1");
    expect(inputsOf("operation.journal")[1]).toMatchObject({ categoryId: PHARMACY.id, cursor: "2" });
  });

  it("drops the other filters when a category arrives in the address, so they do not hide any of its movements", async () => {
    const { inputsOf } = await setup([entry(1)]);
    await screen.findByText("Lunch 1");
    await choose("Cuenta", "Cash (ARS)");
    await typeDate("Desde", "2026-12-01");

    act(() => nav.go(`/l/${LEDGER_A}/journal?${address}`));

    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toEqual(asked({ categoryId: PHARMACY.id })));
    expect(selectTrigger("Cuenta")).toHaveTextContent("Todas las cuentas");
    expect(dateValue("Desde")).toBe("");
  });

  it("keeps the other filters when the category is let go", async () => {
    nav.reset(address);
    const { inputsOf } = await setup([spent()]);
    await screen.findByText("Lunch 1");
    await choose("Cuenta", "Bank (ARS)");
    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toEqual(asked({ accountId: BANK_ARS.id, categoryId: PHARMACY.id })));

    await letGo();

    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toEqual(asked({ accountId: BANK_ARS.id })));
    expect(selectTrigger("Cuenta")).toHaveTextContent("Bank (ARS)");
  });

  it("looks for no later reversals, as all of a category's movements are in force", async () => {
    nav.reset(address);
    const { inputsOf } = await setup([spent()]);
    await screen.findByText("Lunch 1");
    await typeDate("Hasta", "2026-12-01");
    await waitFor(() => expect(inputsOf("operation.journal").at(-1)).toMatchObject({ to: "2026-12-01" }));
    await screen.findByText("Lunch 1");
    expect(inputsOf("operation.journal").every((input) => input.from === undefined)).toBe(true);
    expect(screen.getByRole("button", { name: "Anular Lunch 1" })).not.toHaveAttribute("aria-disabled");
  });

  it("says nothing matches rather than that nothing was recorded", async () => {
    nav.reset(address);
    await setup([]);
    expect(await screen.findByText("Nada coincide con estos filtros.")).toBeInTheDocument();
  });

  it("does not name a category it does not know, and still lets it go", async () => {
    nav.reset("category=99999999-9999-4999-8999-999999999999");
    await setup([]);
    expect(await screen.findByText("Solo los movimientos vigentes de la categoría elegida.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Quitar filtro" })).toBeInTheDocument();
  });
});

describe("reversing", () => {
  it("requires a reason and takes the operation's own date by leaving the date to the server", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.reverse": () => ({ reversalOperationId: "r", entryId: "e", seq: 2, replayed: false }) });
    const dialog = await openDialog("Anular", "Lunch 1");
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con la misma fecha que ella. Las dos quedan en Movimientos.")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
    expect(await dialog.findByText("Indique por qué se anula.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Motivo"), "Wrong amount");
    const before = inputsOf("operation.journal").length;
    await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("operation.reverse")).toEqual([
      { ledgerId: LEDGER_A, operationId: entry(1).operationId, reason: "Wrong amount", idempotencyKey: expect.any(String), confirmed: false },
    ]);
    await waitFor(() => expect(inputsOf("operation.journal").length).toBeGreaterThan(before));
  });

  it("dates the reversal of a future operation like the operation", async () => {
    await setup([entry(1, { effectiveAt: "2027-01-10T13:00:00.000Z" })]);
    const dialog = await openDialog("Anular", "Lunch 1");
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con la misma fecha que ella. Las dos quedan en Movimientos.")).toBeInTheDocument();
  });

  it("offers another date, starting at the operation's own", async () => {
    const { inputsOf } = await setup([entry(1)], { "operation.reverse": () => ({}) });
    const dialog = await openDialog("Anular", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("Motivo"), "Wrong");
    const otherDate = dialog.getByRole("checkbox", { name: "Elegir otra fecha" });
    expect(otherDate).toHaveAccessibleDescription("Los saldos la siguen contando desde su fecha hasta la que elija; en los informes, la anulación se resta en la fecha elegida.");
    await userEvent.click(otherDate);
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con la fecha que elija. Las dos quedan en Movimientos.")).toBeInTheDocument();
    expect(dialog.queryByText(/con la misma fecha que ella/)).not.toBeInTheDocument();
    expect(dateValue("Fecha", dialog)).toBe("2026-12-01");
    await typeDate("Fecha", "2026-11-30", dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
    expect(await dialog.findByText("Elija un momento entre el de la operación, 1 dic 2026, 13:00, y ahora.")).toBeInTheDocument();
    await typeDate("Fecha", "2026-12-05", dialog);
    await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
    await waitFor(() => expect(inputsOf("operation.reverse")).toHaveLength(1));
    expect(inputsOf("operation.reverse")[0]).toMatchObject({ effectiveAt: "2026-12-05T13:00:00Z" });
  });

  it("dates the reversal of a locked operation today, or on an open day before it", async () => {
    await setup([entry(1)], {}, { ledger: { lockedThrough: "2026-12-15" } });
    const dialog = await openDialog("Anular", "Lunch 1");
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con fecha de hoy porque la suya está bloqueada. Las dos quedan en Movimientos.")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("checkbox", { name: "Elegir otra fecha" }));
    expect(dateValue("Fecha", dialog)).toBe("2026-12-16");
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con la fecha que elija. Las dos quedan en Movimientos.")).toBeInTheDocument();
    expect(dialog.queryByText(/porque la suya está bloqueada/)).not.toBeInTheDocument();
  });

  it("offers no other date when every earlier day is locked", async () => {
    await setup([entry(1)], {}, { ledger: { lockedThrough: "2026-12-22" } });
    const dialog = await openDialog("Anular", "Lunch 1");
    expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(dialog.getByText("Registra exactamente lo contrario de la operación, con fecha de hoy porque la suya está bloqueada. Las dos quedan en Movimientos.")).toBeInTheDocument();
  });

  it.each([
    ["ACCOUNT_CLOSED", /Primero reábrala/],
    ["PERIOD_LOCKED", /período bloqueado/],
  ])("explains %s and keeps the reason typed", async (code, expected) => {
    await setup([entry(1)], { "operation.reverse": reject(code) });
    const dialog = await openDialog("Anular", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("Motivo"), "Wrong{Enter}");
    expect(await dialog.findByRole("alert")).toHaveTextContent(expected);
    expect(dialog.getByLabelText("Motivo")).toHaveValue("Wrong");
  });

  describe("an income already spent", () => {
    const income = entry(1, { type: "INCOME", postings: [posting(BANK_ARS, "100"), posting(EARNINGS, "-100")] });
    const belowZero = apiError("raw server text", {
      code: "UNPROCESSABLE_CONTENT",
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: BANK_ARS.id, name: "Bank", currency: "ARS", current: "20", resulting: "-80" }],
    });
    async function refuse() {
      let attempts = 0;
      const view = await setup([income], {
        "operation.reverse": () => {
          attempts += 1;
          if (attempts === 1) throw belowZero;
          return {};
        },
      });
      const dialog = await openDialog("Anular", "Lunch 1");
      await userEvent.type(dialog.getByLabelText("Motivo"), "Never paid");
      await userEvent.click(dialog.getByRole("checkbox", { name: "Elegir otra fecha" }));
      await typeDate("Fecha", "2026-12-05", dialog);
      await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
      const question = within(await screen.findByRole("dialog", { name: "El saldo quedaría en negativo" }));
      return { ...view, question };
    }
    const reversal = () => screen.queryByRole("dialog", { name: "Anular Lunch 1" });
    const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    it("asks first, and on «Registrar igual» annuls with the same request, confirmed", async () => {
      const success = vi.spyOn(TOAST_API, "success");
      const { inputsOf, question } = await refuse();
      expect(question.getByText("Saldo resultante")).toBeInTheDocument();
      expect(success).not.toHaveBeenCalled();
      await userEvent.click(question.getByRole("button", { name: "Registrar igual" }));
      await gone();
      const [first, second] = inputsOf("operation.reverse");
      expect(first).toMatchObject({ confirmed: false, reason: "Never paid", effectiveAt: "2026-12-05T13:00:00Z", idempotencyKey: expect.any(String) });
      expect(second).toEqual({ ...first, confirmed: true });
      expect(success).toHaveBeenCalledWith("Se anuló Lunch 1.");
    });

    it.each([
      ["«Cancelar»", (question: ReturnType<typeof within>) => userEvent.click(question.getByRole("button", { name: "Cancelar" }))],
      ["the close button", (question: ReturnType<typeof within>) => userEvent.click(question.getByRole("button", { name: "Cerrar" }))],
      ["Escape", () => userEvent.keyboard("{Escape}")],
    ])("stays on the annulment after leaving the question with %s, and sends it again unconfirmed", async (_how, leave) => {
      const { inputsOf, question } = await refuse();
      await leave(question);
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "El saldo quedaría en negativo" })).not.toBeInTheDocument());
      expect(reversal()).toBeInTheDocument();
      const dialog = within(reversal()!);
      expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
      expect(dialog.getByLabelText("Motivo")).toHaveValue("Never paid");
      expect(inputsOf("operation.reverse")).toHaveLength(1);
      await userEvent.click(dialog.getByRole("button", { name: "Anular operación" }));
      await gone();
      const [first, second] = inputsOf("operation.reverse");
      expect(second).toEqual(first);
      expect(second).toMatchObject({ confirmed: false });
    });
  });
});

describe("correcting", () => {
  it("opens the operation form filled in and sends the replacement", async () => {
    const { inputsOf } = await setup([spent()], { "operation.correct": () => ({ reversalOperationId: "r", operationId: "n", replayed: false }) });
    const dialog = await openDialog("Corregir", "Lunch 1");
    expect(dialog.getByText("La original se anula y esta toma su lugar. Las dos quedan en Movimientos.")).toBeInTheDocument();
    expect(selectTrigger("Pagado desde")).toHaveTextContent("Bank (ARS)");
    expect(selectTrigger("Categoría")).toHaveTextContent("Pharmacy");
    expect(dateValue("Fecha", dialog)).toBe("2026-12-01");
    const amount = dialog.getByLabelText("Importe (ARS)");
    expect(amount).toHaveValue("100");
    await userEvent.clear(amount);
    await userEvent.type(amount, "90");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    expect(await dialog.findByText("Indique qué estaba mal.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("operation.correct")).toEqual([
      {
        ledgerId: LEDGER_A,
        operationId: entry(1).operationId,
        reason: "Typo",
        redateIfLocked: false,
        confirmed: false,
        categoryId: PHARMACY.id,
        replacement: {
          type: "EXPENSE",
          idempotencyKey: expect.any(String),
          effectiveAt: "2026-12-01T13:00:00.000Z",
          description: "Lunch 1",
          assetAccountId: BANK_ARS.id,
          lines: [{ accountId: SPENDING.id, amount: { currency: "ARS", amount: "90" } }],
        },
      },
    ]);
  });

  it("opens a movement recorded from the home with its category", async () => {
    const { inputsOf } = await setup([spent({ description: "" })], { "operation.correct": () => ({}) });
    const dialog = await openDialog("Corregir", "Pharmacy");
    expect(selectTrigger("Categoría")).toHaveTextContent("Pharmacy");
    expect(dialog.getByRole("textbox", { name: /^Nota/ })).toHaveValue("");
    await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
    expect(inputsOf("operation.correct")[0]).toMatchObject({ categoryId: PHARMACY.id, replacement: { description: "", lines: [{ accountId: SPENDING.id }] } });
  });

  it("sends the category it is changed to along with a correction", async () => {
    const { inputsOf } = await setup([spent()], { "operation.correct": () => ({}) });
    const dialog = await openDialog("Corregir", "Lunch 1");
    await choose("Categoría", GROCERIES.name);
    await userEvent.type(dialog.getByLabelText("Importe (ARS)"), "0");
    await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
    expect(inputsOf("operation.correct")[0]).toMatchObject({ categoryId: GROCERIES.id });
  });

  describe("when only the category changes", () => {
    const user = quickUser();
    const LOCKED = "Este movimiento está en un período bloqueado, así que su categoría no se puede cambiar. Para cambiarla, un propietario tiene que reabrir el período en Configuración.";
    type Dialog = Awaited<ReturnType<typeof openDialog>>;
    const saveCategory = (dialog: Dialog) => user.click(dialog.getByRole("button", { name: "Guardar categoría" }));
    const saveCorrection = (dialog: Dialog) => user.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    function expectRelabelWording(dialog: Dialog) {
      expect(dialog.getByText("Solo cambia la categoría: no se anula nada ni hace falta un motivo.")).toBeInTheDocument();
      expect(dialog.queryByText(/^La original se anula/)).not.toBeInTheDocument();
      expect(dialog.queryByLabelText("¿Por qué se corrige?")).not.toBeInTheDocument();
      expect(dialog.queryByRole("button", { name: "Guardar corrección" })).not.toBeInTheDocument();
    }
    function expectCorrectionWording(dialog: Dialog) {
      expect(dialog.getByText("La original se anula y esta toma su lugar. Las dos quedan en Movimientos.")).toBeInTheDocument();
      expect(dialog.getByLabelText("¿Por qué se corrige?")).toBeRequired();
      expect(dialog.queryByText(/^Solo cambia la categoría/)).not.toBeInTheDocument();
      expect(dialog.queryByRole("button", { name: "Guardar categoría" })).not.toBeInTheDocument();
    }

    it("assigns instead of correcting, without asking why", async () => {
      const success = vi.spyOn(TOAST_API, "success");
      const { inputsOf } = await setup([spent()], { "category.assign": () => undefined });
      const dialog = await openDialog("Corregir", "Lunch 1");
      expectCorrectionWording(dialog);
      await choose("Categoría", GROCERIES.name);
      expectRelabelWording(dialog);
      const before = inputsOf("operation.journal").length;
      await saveCategory(dialog);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(inputsOf("category.assign")).toEqual([{ ledgerId: LEDGER_A, operationId: entry(1).operationId, categoryId: GROCERIES.id }]);
      expect(inputsOf("operation.correct")).toHaveLength(0);
      expect(success).toHaveBeenCalledWith("Se cambió la categoría del movimiento «Lunch 1».");
      await waitFor(() => expect(inputsOf("operation.journal").length).toBeGreaterThan(before));
    });

    it("goes back to a correction, and asks why, once something else changes too", async () => {
      const { inputsOf } = await setup([spent()]);
      const dialog = await openDialog("Corregir", "Lunch 1");
      await choose("Categoría", GROCERIES.name);
      expectRelabelWording(dialog);
      await user.type(dialog.getByLabelText("Importe (ARS)"), "0");
      expectCorrectionWording(dialog);
      await saveCorrection(dialog);
      expect(await dialog.findByText("Indique qué estaba mal.")).toBeInTheDocument();
      expect(inputsOf("operation.correct")).toHaveLength(0);
      expect(inputsOf("category.assign")).toHaveLength(0);
    });

    it("shows the refusal of a locked period and stays open", async () => {
      await setup([spent()], { "category.assign": reject("CATEGORY_LOCKED", LOCKED) });
      const dialog = await openDialog("Corregir", "Lunch 1");
      await choose("Categoría", GROCERIES.name);
      await saveCategory(dialog);
      expect(await dialog.findByRole("alert")).toHaveTextContent(LOCKED);
      expect(selectTrigger("Categoría")).toHaveTextContent(GROCERIES.name);
    });

    it("corrects all the same, and asks why, when moving out of a locked period is ticked", async () => {
      const { inputsOf } = await setup([spent()], { "operation.correct": () => ({}) }, { ledger: { lockedThrough: "2026-12-15" } });
      const dialog = await openDialog("Corregir", "Lunch 1");
      await choose("Categoría", GROCERIES.name);
      expectRelabelWording(dialog);
      await user.click(dialog.getByRole("checkbox", { name: /^Si su fecha está bloqueada/ }));
      expectCorrectionWording(dialog);
      await saveCorrection(dialog);
      expect(await dialog.findByText("Indique qué estaba mal.")).toBeInTheDocument();
      await user.type(dialog.getByLabelText("¿Por qué se corrige?"), "Wrong day");
      await saveCorrection(dialog);
      await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
      expect(inputsOf("operation.correct")[0]).toMatchObject({ redateIfLocked: true, categoryId: GROCERIES.id, reason: "Wrong day" });
      expect(inputsOf("category.assign")).toHaveLength(0);
    });
  });

  it("can move the replacement out of a locked period, when asked to", async () => {
    const { inputsOf } = await setup([spent()], { "operation.correct": () => ({}) }, { ledger: { lockedThrough: "2026-12-15" } });
    const dialog = await openDialog("Corregir", "Lunch 1");
    const redate = dialog.getByRole("checkbox", { name: "Si su fecha está bloqueada, moverla al primer día abierto, 16 dic 2026" });
    expect(redate).not.toBeChecked();
    await userEvent.click(redate);
    await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
    expect(inputsOf("operation.correct")[0]).toMatchObject({ redateIfLocked: true });
  });

  it("explains a locked period, then an operation already reversed", async () => {
    const answers = [reject("PERIOD_LOCKED", "2026-12-01 is on or before the lock date 2026-12-15"), reject("ALREADY_REVERSED")];
    await setup([spent()], { "operation.correct": () => answers.shift()!() });
    const dialog = await openDialog("Corregir", "Lunch 1");
    await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("on or before the lock date 2026-12-15");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
    await waitFor(() => expect(dialog.getByRole("alert")).toHaveTextContent("Esta operación ya fue anulada"));
  });

  it("asks again for the reason of an adjustment, which the journal does not show", async () => {
    await setup([entry(1, { type: "ADJUSTMENT", postings: [posting(CASH_ARS, "-5"), posting(UNRECONCILED, "5")] })]);
    const dialog = await openDialog("Corregir", "Lunch 1");
    expect(selectTrigger("El saldo debe")).toHaveTextContent("Bajar");
    expect(dialog.getByLabelText("Motivo")).toHaveValue("");
    expect(dialog.getByText(/^La sección Movimientos no muestra el motivo original/)).toBeInTheDocument();
  });

  describe("a conversion", () => {
    const swap = entry(1, {
      type: "CONVERSION",
      category: EXCHANGE,
      postings: [posting(BANK_USD, "-1.505"), posting(CLEARING_USD, "1.505"), posting(CLEARING_EUR, "-3.9"), posting(BANK_EUR, "3.9")],
    });
    const currencies = [{ code: "ARS", kind: "FIAT" as const, scale: 2 }, { code: "USD", kind: "FIAT" as const, scale: 3 }, { code: "EUR", kind: "FIAT" as const, scale: 2 }];

    it("reopens its two amounts, with a decimal comma, and the rate they stand for", async () => {
      const { inputsOf } = await setup([swap], { "operation.correct": () => ({}) }, { currencies });
      const dialog = await openDialog("Corregir", "Lunch 1");
      expect(dialog.getByLabelText("Usted entrega (USD)")).toHaveValue("1,505");
      expect(dialog.getByLabelText("Usted recibe (EUR)")).toHaveValue("3,9");
      expect(dialog.getByText("1 USD = 2,59136213 EUR")).toBeInTheDocument();
      expect(dialog.queryByLabelText(/Cuánto valía|tipo de cambio|cotización/i)).not.toBeInTheDocument();
      await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
      await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
      await waitFor(() => expect(inputsOf("operation.correct")).toHaveLength(1));
      expect(inputsOf("operation.correct")[0]!.replacement).toEqual({
        type: "CONVERSION",
        idempotencyKey: expect.any(String),
        effectiveAt: "2026-12-01T13:00:00.000Z",
        description: "Lunch 1",
        fromAccountId: BANK_USD.id,
        toAccountId: BANK_EUR.id,
        from: { currency: "USD", amount: "1.505" },
        to: { currency: "EUR", amount: "3.9" },
      });
    });
  });

  describe("leaving an account below zero", () => {
    const belowZero = apiError("raw server text", {
      code: "UNPROCESSABLE_CONTENT",
      appCode: "BALANCE_BELOW_ZERO",
      belowZero: [{ accountId: BANK_ARS.id, name: "Bank", currency: "ARS", current: "50", resulting: "-850" }],
    });
    async function refuse() {
      let attempts = 0;
      const view = await setup([spent({ effectiveAt: "2026-12-01T13:00:42.000Z" })], {
        "operation.correct": () => {
          attempts += 1;
          if (attempts === 1) throw belowZero;
          return {};
        },
      });
      const dialog = await openDialog("Corregir", "Lunch 1");
      await userEvent.type(dialog.getByLabelText("Importe (ARS)"), "0");
      await userEvent.type(dialog.getByLabelText("¿Por qué se corrige?"), "Typo");
      await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
      const question = within(await screen.findByRole("dialog", { name: "El saldo quedaría en negativo" }));
      return { ...view, question };
    }
    const correction = () => screen.queryByRole("dialog", { name: "Corregir Lunch 1" });
    const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    it("asks first, and on «Registrar igual» corrects with the same request, confirmed", async () => {
      const success = vi.spyOn(TOAST_API, "success");
      const { inputsOf, question } = await refuse();
      expect(success).not.toHaveBeenCalled();
      await userEvent.click(question.getByRole("button", { name: "Registrar igual" }));
      await gone();
      const [first, second] = inputsOf("operation.correct");
      expect(second).toEqual({ ...first, confirmed: true });
      expect(first).toMatchObject({ confirmed: false, reason: "Typo", categoryId: PHARMACY.id, replacement: { effectiveAt: "2026-12-01T13:00:42.000Z" } });
      expect(success).toHaveBeenCalledWith("Se corrigió Lunch 1.");
    });

    it.each([
      ["«Cancelar»", (question: ReturnType<typeof within>) => userEvent.click(question.getByRole("button", { name: "Cancelar" }))],
      ["the close button", (question: ReturnType<typeof within>) => userEvent.click(question.getByRole("button", { name: "Cerrar" }))],
      ["Escape", () => userEvent.keyboard("{Escape}")],
    ])("stays on the correction after leaving the question with %s, and saves it again unconfirmed", async (_how, leave) => {
      const { inputsOf, question } = await refuse();
      await leave(question);
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "El saldo quedaría en negativo" })).not.toBeInTheDocument());
      expect(correction()).toBeInTheDocument();
      const dialog = within(correction()!);
      expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
      expect(dialog.getByLabelText("Importe (ARS)")).toHaveValue("1000");
      expect(dialog.getByLabelText("¿Por qué se corrige?")).toHaveValue("Typo");
      await userEvent.click(dialog.getByRole("button", { name: "Guardar corrección" }));
      await gone();
      const [first, second] = inputsOf("operation.correct");
      // Dated like the original both times: the form holds no instant of its own for the attempt given up.
      expect(second).toEqual(first);
      expect(second).toMatchObject({ confirmed: false, replacement: { effectiveAt: "2026-12-01T13:00:42.000Z" } });
    });
  });

  it("says when the form cannot read an operation back, and points to what still works", async () => {
    const leisure = account(40, { name: "Leisure", kind: "EXPENSE" });
    await setup([entry(1, { postings: [posting(FOOD, "60"), posting(leisure, "40"), posting(BANK_ARS, "-100")] })], { "account.list": () => [...ACCOUNTS, leisure] });
    const dialog = await openDialog("Corregir", "Lunch 1");
    expect(dialog.getByText(/^Este formulario no puede leerla tal como está registrada/)).toHaveTextContent("para cambiar solo su categoría, use «Cambiar categoría»");
    expect(dialog.queryByRole("form")).not.toBeInTheDocument();
  });
});

describe("changing only the category", () => {
  const user = quickUser();
  async function openChange(title: string) {
    await user.click(await screen.findByRole("button", { name: `Cambiar categoría de ${title}` }));
    return within(await screen.findByRole("dialog", { name: `Cambiar categoría del movimiento «${title}»` }));
  }
  const save = (dialog: Awaited<ReturnType<typeof openChange>>) => user.click(dialog.getByRole("button", { name: "Guardar categoría" }));

  it("changes the category of a live movement, choosing from the list of its type", async () => {
    const success = vi.spyOn(TOAST_API, "success");
    const { inputsOf } = await setup([spent()], { "category.assign": () => undefined });
    const dialog = await openChange("Lunch 1");
    expect(selectTrigger("Categoría")).toHaveTextContent("Pharmacy");
    expect(await optionsOf("Categoría")).toEqual([PHARMACY.name, GROCERIES.name]);
    await choose("Categoría", GROCERIES.name);
    const before = inputsOf("operation.journal").length;
    await save(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("category.assign")).toEqual([{ ledgerId: LEDGER_A, operationId: entry(1).operationId, categoryId: GROCERIES.id }]);
    expect(success).toHaveBeenCalledWith("Se cambió la categoría del movimiento «Lunch 1».");
    await waitFor(() => expect(inputsOf("operation.journal").length).toBeGreaterThan(before));
  });

  it("asks for one when the movement had none", async () => {
    const { inputsOf } = await setup([entry(1, { type: "TRANSFER" })], { "category.assign": () => undefined });
    const dialog = await openChange("Lunch 1");
    await save(dialog);
    expect(await dialog.findByText("Elija una categoría.")).toBeInTheDocument();
    expect(inputsOf("category.assign")).toHaveLength(0);
    expect(await optionsOf("Categoría")).toEqual([SAVING.name]);
  });

  it("says when the type has no category yet", async () => {
    await setup([spent()], { "category.list": () => [] });
    const dialog = await openChange("Lunch 1");
    const link = dialog.getByRole("link", { name: "Ajustes → Categorías" });
    expect(link).toHaveAttribute("href", `/l/${LEDGER_A}/categories`);
    expect(link.parentElement).toHaveTextContent("Todavía no hay categorías para este tipo. Créelas en Ajustes → Categorías.");
  });

  it("is possible when the movement's account is closed, which a correction is not", async () => {
    const accounts = ACCOUNTS.map((a) => (a.id === BANK_ARS.id ? { ...a, status: "CLOSED" as const } : a));
    const { inputsOf } = await setup([spent()], { "account.list": () => accounts, "category.assign": () => undefined });
    const dialog = await openChange("Lunch 1");
    await choose("Categoría", GROCERIES.name);
    await save(dialog);
    await waitFor(() => expect(inputsOf("category.assign")).toHaveLength(1));
  });

  it("shows a refusal as the form's error and keeps what was chosen", async () => {
    const refusal = "Este movimiento está en un período bloqueado, así que su categoría no se puede cambiar.";
    await setup([spent()], { "category.assign": reject("CATEGORY_LOCKED", refusal) });
    const dialog = await openChange("Lunch 1");
    await choose("Categoría", GROCERIES.name);
    await save(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent(refusal);
    expect(selectTrigger("Categoría")).toHaveTextContent(GROCERIES.name);
  });

  it("closes without saving or saying it changed when the category is left as it was", async () => {
    const success = vi.spyOn(TOAST_API, "success");
    const { inputsOf } = await setup([spent()], { "category.assign": () => undefined });
    await save(await openChange("Lunch 1"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inputsOf("category.assign")).toHaveLength(0);
    expect(success).not.toHaveBeenCalled();
  });

  it("is not offered for an annulled movement, its reversal, an opening balance or an adjustment", async () => {
    const annulled = entry(1);
    await setup([
      entry(5),
      entry(4, { type: "OPENING_BALANCE", description: "Opening", postings: [posting(CASH_ARS, "5"), posting(UNRECONCILED, "-5")] }),
      entry(3, { type: "ADJUSTMENT", description: "Count", postings: [posting(CASH_ARS, "-5"), posting(UNRECONCILED, "5")] }),
      reversalOf(annulled, 2),
      annulled,
    ]);
    await screen.findByText("Lunch 5");
    expect(screen.getAllByRole("button", { name: /^Cambiar categoría/ }).map((button) => button.getAttribute("aria-label"))).toEqual(["Cambiar categoría de Lunch 5"]);
  });
});
