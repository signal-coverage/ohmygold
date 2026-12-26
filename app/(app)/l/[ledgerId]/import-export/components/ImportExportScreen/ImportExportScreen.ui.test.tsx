import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_A, LEDGER_B, overview } from "@/lib/testing/ledgers";
import { renderInLedger } from "@/lib/testing/renderInLedger";
import type { ApiHandlers } from "@/lib/testing/renderWithApi";
import type { WorkbookPreview } from "@/lib/workbook/types";
import { ImportExportScreen } from ".";

type Ledger = Parameters<typeof overview>[0];
type Answer = (form: Record<string, FormDataEntryValue>, url: string) => Response | Promise<Response>;

const preview = (over: Partial<WorkbookPreview> = {}): WorkbookPreview => ({
  ok: true,
  issues: [],
  warnings: [],
  summary: { accounts: 9, operations: 12, reversals: 2, entries: 14 },
  balances: [{ accountKey: "ACC-2", accountName: "Bank USD", currency: "USD", native: "1500.5" }],
  belowZero: [],
  target: { ledgerId: LEDGER_A, lastSeq: "14" },
  ...over,
});
const refusal = (issues: object[]) => Response.json({ error: { code: "UNPROCESSABLE_CONTENT", appCode: "WORKBOOK_INVALID", message: "refused", issues } }, { status: 422 });
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

let answers: { preview: Answer; import: Answer; export: Answer };
let requests: { route: string; url: string; form: Record<string, FormDataEntryValue> }[];
const sentTo = (route: string) => requests.filter((r) => r.route === route).map((r) => r.form);

beforeEach(() => {
  requests = [];
  answers = {
    preview: () => Response.json(preview()),
    import: (form) => Response.json({ ledgerId: form.ledgerId, replayed: false }),
    export: () => new Response("bytes", { headers: { "content-disposition": 'attachment; filename="ohmygold-personal.xlsx"' } }),
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const route = url.split("/").at(-1)!.split("?")[0]! as keyof typeof answers;
    const form = init?.body ? Object.fromEntries(init.body as FormData) : {};
    requests.push({ route, url, form });
    return answers[route](form, url);
  });
  // jsdom has neither.
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const HANDLERS: ApiHandlers = { "workbook.imports.list": () => [] };
const setup = (ledger: Ledger = {}, handlers: ApiHandlers = {}) => renderInLedger(<ImportExportScreen />, { ...HANDLERS, ...handlers }, ledger);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const pick = (file: File) => fireEvent.change(screen.getByLabelText("Archivo de Excel"), { target: { files: [file] } });
const xlsx = (content = "one", name = "books.xlsx") => new File([content], name);

async function check({ file = xlsx(), name = "Copy", replace = false } = {}) {
  pick(file);
  const field = screen.getByLabelText("Nombre del libro nuevo");
  await userEvent.clear(field);
  await userEvent.type(field, name);
  if (replace) await userEvent.click(screen.getByRole("checkbox", { name: "Reemplazar Personal" }));
  await press("Revisar el archivo");
}

describe("what a workbook is", () => {
  it("says it is a copy and not a backup, and what the checksum is worth", async () => {
    await setup();
    expect(screen.getByText("Un archivo de Excel es una copia, no un respaldo")).toBeInTheDocument();
    expect(screen.getByText(/suma de verificación detectan daños, no autenticidad/)).toBeInTheDocument();
  });

  it("names no rate or display currency among what it holds", async () => {
    await setup();
    expect(screen.getByText(/cuentas, categorías y operaciones, incluidas las anulaciones/)).toBeInTheDocument();
    expect(screen.queryByText(/tipos de cambio|moneda de visualización/i)).not.toBeInTheDocument();
  });

  it("shows the file this ledger came from, or that it came from none", async () => {
    const { unmount } = await setup();
    expect(await screen.findByText("Este libro no se importó de un archivo de Excel.")).toBeInTheDocument();
    unmount();
    await setup({}, { "workbook.imports.list": () => [{ id: "i", exportCode: "CODE-1", fileHash: "ab".repeat(32), importedAt: "2026-12-20T15:00:00.000Z" }] });
    expect(await screen.findByText("20 dic 2026, 12:00")).toBeInTheDocument();
    expect(screen.getByText("ab".repeat(32))).toBeInTheDocument();
    expect(screen.getByText("CODE-1")).toBeInTheDocument();
  });
});

describe("export", () => {
  it.each([
    ["an owner", {}],
    ["a viewer", { role: "VIEWER" }],
    ["an archived ledger", { ledger: { status: "ARCHIVED" } }],
  ] as [string, Ledger][])("downloads the ledger for %s", async (_who, ledger) => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect([this.download, this.href]).toEqual(["ohmygold-personal.xlsx", "blob:x"]);
    });
    await setup(ledger);
    await press("Exportar este libro");
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(requests.map((r) => r.url)).toEqual([`/api/workbook/export?ledgerId=${LEDGER_A}`]);
    click.mockRestore();
  });

  it("shows why it could not", async () => {
    answers.export = lost;
    await setup();
    await press("Exportar este libro");
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar con el servidor");
  });
});

describe("choosing a file", () => {
  it("asks for a name and an .xlsx within the limit before sending anything", async () => {
    await setup();
    await press("Revisar el archivo");
    expect(screen.getByText("Elija un archivo.")).toBeInTheDocument();
    expect(screen.getByText("Ingrese un nombre.")).toBeInTheDocument();
    for (const [file, message] of [
      [xlsx("x", "books.csv"), "Elija un archivo .xlsx. No se pueden leer otros formatos, incluidos .xls y .csv."],
      [xlsx(""), "El archivo está vacío."],
      [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.xlsx"), "El archivo supera los 5 MiB."],
    ] as const) {
      pick(file);
      await press("Revisar el archivo");
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByLabelText("Archivo de Excel")).toHaveAttribute("aria-invalid", "true");
    }
    expect(requests).toEqual([]);
  });

  it("says how many operations fit", async () => {
    await setup();
    expect(screen.getByText(/de hasta 5 MiB y 5.000 operaciones/)).toBeInTheDocument();
  });

  it("is off for a viewer, by any route", async () => {
    await setup({ role: "VIEWER" });
    pick(xlsx());
    const button = screen.getByRole("button", { name: "Revisar el archivo" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    fireEvent.submit(screen.getByRole("form", { name: "Importar un archivo de Excel" }));
    expect(screen.getByText("Usted es lector de este libro: puede exportarlo, pero no importar.")).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it("offers to replace the ledger only to its owner, and never an archived one", async () => {
    const editor = await setup({ role: "EDITOR" });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Solo un propietario puede reemplazar este libro.")).toBeInTheDocument();
    editor.unmount();
    await setup({ ledger: { status: "ARCHIVED" } });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/replace/i)).not.toBeInTheDocument();
    await check();
    await press("Importar");
    expect(await screen.findByText("Se importó el archivo")).toBeInTheDocument();
    expect(sentTo("import")[0]).not.toHaveProperty("replaceLedgerId");
  });
});

describe("the report", () => {
  it("shows what the file would create, with exact amounts, and moves the focus to it", async () => {
    await setup();
    await check();
    const title = await screen.findByRole("heading", { name: "El archivo se puede importar" });
    expect(title).toHaveFocus();
    expect(screen.getByText(/Todavía no se guardó nada/)).toBeInTheDocument();
    expect(screen.getByText("Operaciones").nextElementSibling).toHaveTextContent("12");
    expect(screen.queryByText("Tipos de cambio")).not.toBeInTheDocument();
    expect(screen.queryByText(/Libro actual:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "No se traslada" })).not.toBeInTheDocument();
    const table = within(screen.getByRole("table", { name: "Saldos después de la importación" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Cuenta", "Saldo"]);
    expect(table.getByRole("row", { name: /Bank USD/ })).toHaveTextContent("1.500,50 USD");
    expect(sentTo("preview")).toEqual([{ file: expect.any(File), name: "Copy" }]);
    expect(sentTo("import")).toEqual([]);
  });

  it("warns that the file was imported before, with the date, and still lets it in", async () => {
    answers.preview = () => Response.json(preview({ warnings: [{ code: "ALREADY_IMPORTED", importedAt: "2026-12-20T15:00:00.000Z" }] }));
    await setup();
    await check();
    expect(await screen.findByText("Ya importó este archivo")).toBeInTheDocument();
    expect(screen.getByText(/20 dic 2026, 12:00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Importar" })).toBeInTheDocument();
  });

  it("lists the accounts that would be left below zero, and still lets the file in", async () => {
    answers.preview = () =>
      Response.json(
        preview({
          belowZero: [
            { accountKey: "ACC-3", accountName: "Efectivo", currency: "ARS", balance: "-500" },
            { accountKey: "ACC-4", accountName: "Wallet", currency: "USDC", balance: "-1.25" },
          ],
        }),
      );
    await setup();
    await check();
    const notice = (await screen.findByText("Cuentas que quedan en negativo")).closest<HTMLElement>('[role="status"]');
    expect(notice).toHaveTextContent("Efectivo: -500,00 ARS");
    expect(notice).toHaveTextContent("Wallet: -1,25 USDC");
    expect(screen.getByRole("button", { name: "Importar" })).toBeInTheDocument();
  });

  it("says nothing of balances below zero when there are none", async () => {
    await setup();
    await check();
    await screen.findByRole("heading", { name: "El archivo se puede importar" });
    expect(screen.queryByText("Cuentas que quedan en negativo")).not.toBeInTheDocument();
  });

  it.each([
    ["the file cannot be read", (issues: object[]) => refusal(issues)],
    ["its operations do not add up", (issues: WorkbookPreview["issues"]) => Response.json(preview({ ok: false, issues, balances: [] }))],
  ])("lists every problem by sheet, row, column and message when %s", async (_when, respond) => {
    const issues = [
      { sheet: "Diario", row: 4, column: "Native", message: "the Journal says 1" },
      { sheet: "File", message: "is odd" },
    ];
    answers.preview = () => respond(issues);
    await setup();
    await check();
    expect(await screen.findByRole("heading", { name: "El archivo no se puede importar" })).toHaveFocus();
    const table = within(screen.getByRole("table", { name: "Problemas en el archivo" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Hoja", "Fila", "Columna", "Problema"]);
    expect(table.getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["Diario", "4", "Native", "the Journal says 1"],
      ["File", "Ninguna", "Ninguna", "is odd"],
    ]);
    expect(screen.queryByRole("button", { name: "Importar" })).not.toBeInTheDocument();
    await press("Elegir otro archivo");
    expect(screen.getByLabelText("Nombre del libro nuevo")).toHaveValue("Copy");
    expect(screen.getByText("Elegido: books.xlsx")).toBeInTheDocument();
  });

  it("shows another failure next to the form", async () => {
    answers.preview = lost;
    await setup();
    await check();
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar con el servidor");
    expect(screen.getByRole("button", { name: "Revisar el archivo" })).toBeInTheDocument();
  });

  it("is dropped when the page is left, because the ledger may change meanwhile", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ImportExportScreen />
      </Activity>
    );
    const { rerender } = await renderInLedger(page("visible"), HANDLERS);
    await check();
    await screen.findByRole("heading", { name: "El archivo se puede importar" });
    const { LedgerBoundary } = await import("@/components/LedgerBoundary");
    rerender(<LedgerBoundary ledgerId={LEDGER_A}>{page("hidden")}</LedgerBoundary>);
    rerender(<LedgerBoundary ledgerId={LEDGER_A}>{page("visible")}</LedgerBoundary>);
    expect(await screen.findByRole("button", { name: "Revisar el archivo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Importar" })).not.toBeInTheDocument();
  });
});

describe("importing into a new ledger", () => {
  it("goes from the file to the new ledger, and refreshes the list of ledgers", async () => {
    const { calls } = await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    expect(await screen.findByRole("heading", { name: "Se importó el archivo" })).toHaveFocus();
    const [sent] = sentTo("import");
    expect(sent).toEqual({ file: expect.any(File), name: "Copy", ledgerId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(screen.getByRole("link", { name: "Abrir el libro nuevo" })).toHaveAttribute("href", `/l/${sent!.ledgerId as string}`);
    await waitFor(() => expect(calls.filter((c) => c.path === "ledger.overview").length).toBeGreaterThan(1));
  });

  it("is sent once however often it is pressed", async () => {
    let finish: (response: Response) => void = () => {};
    answers.import = () => new Promise((resolve) => (finish = resolve));
    await setup();
    await check();
    const button = await screen.findByRole("button", { name: "Importar" });
    await userEvent.dblClick(button);
    fireEvent.submit(screen.getByRole("form", { name: "Importar" }));
    expect(sentTo("import")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Import/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Elegir otro archivo" })).toBeDisabled();
    await act(async () => finish(Response.json({ ledgerId: LEDGER_B, replayed: false })));
    expect(await screen.findByText("Se importó el archivo")).toBeInTheDocument();
  });

  it("repeats the same request after a lost reply, even when the file is chosen again", async () => {
    answers.import = lost;
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo conectar con el servidor");
    expect(screen.getByRole("alert")).toHaveTextContent("Reintentar es seguro");
    await press("Importar");
    await waitFor(() => expect(sentTo("import")).toHaveLength(2));
    await press("Elegir otro archivo");
    await check({ file: xlsx("one", "renamed.xlsx") });
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replayed: true });
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    await screen.findByText("Se importó el archivo");
    const ids = sentTo("import").map((f) => f.ledgerId);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
  });

  it("takes a new id for another file, and for the next import", async () => {
    answers.import = lost;
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    await screen.findByRole("alert");
    await press("Elegir otro archivo");
    await check({ file: xlsx("two") });
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replayed: false });
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    await userEvent.click(await screen.findByRole("button", { name: "Importar otro archivo" }));
    expect(screen.getByLabelText("Nombre del libro nuevo")).toHaveValue("");
    await check({ file: xlsx("two") });
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    await screen.findByText("Se importó el archivo");
    expect(new Set(sentTo("import").map((f) => f.ledgerId)).size).toBe(3);
  });

  it("shows the problems when only the import finds them", async () => {
    answers.import = () => refusal([{ sheet: "Operations", row: 3, message: "no" }]);
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Importar" }));
    expect(await screen.findByRole("heading", { name: "El archivo no se puede importar" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "no" })).toBeInTheDocument();
  });
});

describe("replacing the ledger", () => {
  const NAME = "Nombre del libro a reemplazar";

  it("needs its name typed, and sends the state the preview saw", async () => {
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, archivedLedgerId: LEDGER_A, replaced: true });
    await setup();
    await check({ replace: true });
    expect(sentTo("preview")).toEqual([{ file: expect.any(File), name: "Copy", replaceLedgerId: LEDGER_A }]);
    const button = await screen.findByRole("button", { name: "Importar y reemplazar" });
    expect(screen.getByText(/No se borra nada/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(NAME), "personal");
    await userEvent.click(button);
    expect(await screen.findByText('Escriba "Personal", exactamente como está escrito.')).toBeInTheDocument();
    expect(sentTo("import")).toEqual([]);
    await userEvent.clear(screen.getByLabelText(NAME));
    await userEvent.type(screen.getByLabelText(NAME), "Personal");
    await userEvent.click(button);
    expect(await screen.findByRole("heading", { name: "Se reemplazó Personal" })).toBeInTheDocument();
    expect(sentTo("import")).toEqual([{ file: expect.any(File), name: "Copy", ledgerId: expect.any(String), replaceLedgerId: LEDGER_A, expectedLastSeq: "14", confirm: "true" }]);
  });

  it("lists what the new ledger will not have, and says to set the lock again", async () => {
    await setup();
    await check({ replace: true });
    const list = within(await screen.findByRole("list", { name: "No se traslada" }));
    const items = list.getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toHaveLength(5);
    for (const [i, what] of [/bloqueo de período.*períodos cerrados.*vuelva a definir/i, /saldos declarados/i, /demás miembros.*roles/i, /historial de auditoría/i, /etiquetas/i].entries()) expect(items[i]).toMatch(what);
  });

  it.each([
    ["15", 14, true],
    ["14", 14, false],
    ["9", 14, false],
    ["9007199254740993", 14, true],
  ])("compares the %s entries of the ledger with the %i of the file, and warns only when the file has fewer", async (lastSeq, entries, isWarned) => {
    answers.preview = () => Response.json(preview({ summary: { ...preview().summary, entries }, target: { ledgerId: LEDGER_A, lastSeq } }));
    await setup();
    await check({ replace: true });
    const count = BigInt(lastSeq).toLocaleString("de-DE");
    expect(await screen.findByText(`Libro actual: ${count} asientos · Archivo: ${entries} asientos`)).toBeInTheDocument();
    const warning = "El archivo tiene menos asientos que el libro actual; al reemplazarlo se archivarán asientos que el archivo no contiene.";
    if (isWarned) expect(screen.getByText(warning)).toBeInTheDocument();
    else expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });

  it("explains that both ledgers are active when the old one had changed", async () => {
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replaced: false });
    await setup();
    await check({ replace: true });
    await userEvent.type(await screen.findByLabelText(NAME), "Personal");
    await press("Importar y reemplazar");
    expect(await screen.findByRole("heading", { name: "No se reemplazó Personal" })).toBeInTheDocument();
    expect(screen.getByText(/Los dos libros están activos/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir el libro nuevo" })).toBeInTheDocument();
  });

  it("can be tried again after a lost reply, although the ledger was archived meanwhile", async () => {
    let current = overview();
    answers.import = () => {
      current = overview({ ledger: { status: "ARCHIVED" } });
      return lost();
    };
    await setup({}, { "ledger.overview": () => current });
    await check({ replace: true });
    await userEvent.type(await screen.findByLabelText(NAME), "Personal");
    await press("Importar y reemplazar");
    expect(await screen.findByText("Este libro está archivado")).toBeInTheDocument();
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, archivedLedgerId: LEDGER_A, replaced: true });
    await press("Importar y reemplazar");
    expect(await screen.findByRole("heading", { name: "Se reemplazó Personal" })).toBeInTheDocument();
    const [first, second] = sentTo("import");
    expect(second).toEqual(first);
  });
});
