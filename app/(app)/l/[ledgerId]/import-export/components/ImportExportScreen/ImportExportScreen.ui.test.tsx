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
  functionalCurrency: "ARS",
  summary: { accounts: 9, operations: 12, reversals: 2, rates: 3, entries: 14 },
  balances: [{ accountKey: "ACC-2", accountName: "Bank USD", currency: "USD", native: "1500.5", functional: "-1800600.25" }],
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
const pick = (file: File) => fireEvent.change(screen.getByLabelText("Workbook"), { target: { files: [file] } });
const xlsx = (content = "one", name = "books.xlsx") => new File([content], name);

async function check({ file = xlsx(), name = "Copy", replace = false } = {}) {
  pick(file);
  const field = screen.getByLabelText("Name of the new ledger");
  await userEvent.clear(field);
  await userEvent.type(field, name);
  if (replace) await userEvent.click(screen.getByRole("checkbox", { name: "Replace Personal" }));
  await press("Check the file");
}

describe("what a workbook is", () => {
  it("says it is a copy and not a backup, and what the checksum is worth", async () => {
    await setup();
    expect(screen.getByText("A workbook is a copy, not a backup")).toBeInTheDocument();
    expect(screen.getByText(/checksum .*detect corruption, not authenticity/)).toBeInTheDocument();
  });

  it("shows the file this ledger came from, or that it came from none", async () => {
    const { unmount } = await setup();
    expect(await screen.findByText("This ledger was not imported from a workbook.")).toBeInTheDocument();
    unmount();
    await setup({}, { "workbook.imports.list": () => [{ id: "i", exportCode: "CODE-1", fileHash: "ab".repeat(32), importedAt: "2026-12-20T15:00:00.000Z" }] });
    expect(await screen.findByText("Dec 20, 2026, 12:00")).toBeInTheDocument();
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
    await press("Export this ledger");
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(requests.map((r) => r.url)).toEqual([`/api/workbook/export?ledgerId=${LEDGER_A}`]);
    click.mockRestore();
  });

  it("shows why it could not", async () => {
    answers.export = lost;
    await setup();
    await press("Export this ledger");
    expect(await screen.findByRole("alert")).toHaveTextContent("server could not be reached");
  });
});

describe("choosing a file", () => {
  it("asks for a name and an .xlsx within the limit before sending anything", async () => {
    await setup();
    await press("Check the file");
    expect(screen.getByText("Choose a file.")).toBeInTheDocument();
    expect(screen.getByText("Enter a name.")).toBeInTheDocument();
    for (const [file, message] of [
      [xlsx("x", "books.csv"), "Choose an .xlsx file. Other formats, .xls and .csv included, cannot be read."],
      [xlsx(""), "The file is empty."],
      [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.xlsx"), "The file is larger than 5 MiB."],
    ] as const) {
      pick(file);
      await press("Check the file");
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getByLabelText("Workbook")).toHaveAttribute("aria-invalid", "true");
    }
    expect(requests).toEqual([]);
  });

  it("says how many operations fit", async () => {
    await setup();
    expect(screen.getByText(/at most 5 MiB and 5,000 operations/)).toBeInTheDocument();
  });

  it("is off for a viewer, by any route", async () => {
    await setup({ role: "VIEWER" });
    pick(xlsx());
    const button = screen.getByRole("button", { name: "Check the file" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    fireEvent.submit(screen.getByRole("form", { name: "Import a workbook" }));
    expect(screen.getByText("You are a viewer of this ledger, so you can export it but not import.")).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it("offers to replace the ledger only to its owner, and never an archived one", async () => {
    const editor = await setup({ role: "EDITOR" });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Only an owner can replace this ledger.")).toBeInTheDocument();
    editor.unmount();
    await setup({ ledger: { status: "ARCHIVED" } });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/replace/i)).not.toBeInTheDocument();
    await check();
    await press("Import");
    expect(await screen.findByText("The file was imported")).toBeInTheDocument();
    expect(sentTo("import")[0]).not.toHaveProperty("replaceLedgerId");
  });
});

describe("the report", () => {
  it("shows what the file would create, with exact amounts, and moves the focus to it", async () => {
    await setup();
    await check();
    const title = await screen.findByRole("heading", { name: "The file can be imported" });
    expect(title).toHaveFocus();
    expect(screen.getByText(/Nothing has been stored yet/)).toBeInTheDocument();
    expect(screen.getByText("Operations").nextElementSibling).toHaveTextContent("12");
    expect(screen.queryByText(/Current ledger:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Not carried over" })).not.toBeInTheDocument();
    const row = within(screen.getByRole("table", { name: "Balances after the import" })).getByRole("row", { name: /Bank USD/ });
    expect(row).toHaveTextContent("1,500.50 USD");
    expect(row).toHaveTextContent("-1,800,600.25 ARS");
    expect(sentTo("preview")).toEqual([{ file: expect.any(File), name: "Copy" }]);
    expect(sentTo("import")).toEqual([]);
  });

  it("warns that the file was imported before, with the date, and still lets it in", async () => {
    answers.preview = () => Response.json(preview({ warnings: [{ code: "ALREADY_IMPORTED", importedAt: "2026-12-20T15:00:00.000Z" }] }));
    await setup();
    await check();
    expect(await screen.findByText("You already imported this file")).toBeInTheDocument();
    expect(screen.getByText(/Dec 20, 2026, 12:00/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import" })).toBeInTheDocument();
  });

  it.each([
    ["the file cannot be read", (issues: object[]) => refusal(issues)],
    ["its operations do not add up", (issues: WorkbookPreview["issues"]) => Response.json(preview({ ok: false, issues, balances: [] }))],
  ])("lists every problem by sheet, row, column and message when %s", async (_when, respond) => {
    const issues = [
      { sheet: "Journal", row: 4, column: "Native", message: "the Journal says 1" },
      { sheet: "File", message: "is odd" },
    ];
    answers.preview = () => respond(issues);
    await setup();
    await check();
    expect(await screen.findByRole("heading", { name: "The file cannot be imported" })).toHaveFocus();
    const table = within(screen.getByRole("table", { name: "Problems in the file" }));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Sheet", "Row", "Column", "Problem"]);
    expect(table.getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["Journal", "4", "Native", "the Journal says 1"],
      ["File", "None", "None", "is odd"],
    ]);
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
    await press("Choose another file");
    expect(screen.getByLabelText("Name of the new ledger")).toHaveValue("Copy");
    expect(screen.getByText("Chosen: books.xlsx")).toBeInTheDocument();
  });

  it("shows another failure next to the form", async () => {
    answers.preview = lost;
    await setup();
    await check();
    expect(await screen.findByRole("alert")).toHaveTextContent("server could not be reached");
    expect(screen.getByRole("button", { name: "Check the file" })).toBeInTheDocument();
  });

  it("is dropped when the page is left, because the ledger may change meanwhile", async () => {
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ImportExportScreen />
      </Activity>
    );
    const { rerender } = await renderInLedger(page("visible"), HANDLERS);
    await check();
    await screen.findByRole("heading", { name: "The file can be imported" });
    const { LedgerBoundary } = await import("@/components/LedgerBoundary");
    rerender(<LedgerBoundary ledgerId={LEDGER_A}>{page("hidden")}</LedgerBoundary>);
    rerender(<LedgerBoundary ledgerId={LEDGER_A}>{page("visible")}</LedgerBoundary>);
    expect(await screen.findByRole("button", { name: "Check the file" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
  });
});

describe("importing into a new ledger", () => {
  it("goes from the file to the new ledger, and refreshes the list of ledgers", async () => {
    const { calls } = await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    expect(await screen.findByRole("heading", { name: "The file was imported" })).toHaveFocus();
    const [sent] = sentTo("import");
    expect(sent).toEqual({ file: expect.any(File), name: "Copy", ledgerId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(screen.getByRole("link", { name: "Open the new ledger" })).toHaveAttribute("href", `/l/${sent!.ledgerId as string}`);
    await waitFor(() => expect(calls.filter((c) => c.path === "ledger.overview").length).toBeGreaterThan(1));
  });

  it("is sent once however often it is pressed", async () => {
    let finish: (response: Response) => void = () => {};
    answers.import = () => new Promise((resolve) => (finish = resolve));
    await setup();
    await check();
    const button = await screen.findByRole("button", { name: "Import" });
    await userEvent.dblClick(button);
    fireEvent.submit(screen.getByRole("form", { name: "Import" }));
    expect(sentTo("import")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Import/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Choose another file" })).toBeDisabled();
    await act(async () => finish(Response.json({ ledgerId: LEDGER_B, replayed: false })));
    expect(await screen.findByText("The file was imported")).toBeInTheDocument();
  });

  it("repeats the same request after a lost reply, even when the file is chosen again", async () => {
    answers.import = lost;
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("server could not be reached");
    expect(screen.getByRole("alert")).toHaveTextContent("Trying again is safe");
    await press("Import");
    await waitFor(() => expect(sentTo("import")).toHaveLength(2));
    await press("Choose another file");
    await check({ file: xlsx("one", "renamed.xlsx") });
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replayed: true });
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    await screen.findByText("The file was imported");
    const ids = sentTo("import").map((f) => f.ledgerId);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
  });

  it("takes a new id for another file, and for the next import", async () => {
    answers.import = lost;
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    await screen.findByRole("alert");
    await press("Choose another file");
    await check({ file: xlsx("two") });
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replayed: false });
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    await userEvent.click(await screen.findByRole("button", { name: "Import another file" }));
    expect(screen.getByLabelText("Name of the new ledger")).toHaveValue("");
    await check({ file: xlsx("two") });
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    await screen.findByText("The file was imported");
    expect(new Set(sentTo("import").map((f) => f.ledgerId)).size).toBe(3);
  });

  it("shows the problems when only the import finds them", async () => {
    answers.import = () => refusal([{ sheet: "Operations", row: 3, message: "no" }]);
    await setup();
    await check();
    await userEvent.click(await screen.findByRole("button", { name: "Import" }));
    expect(await screen.findByRole("heading", { name: "The file cannot be imported" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "no" })).toBeInTheDocument();
  });
});

describe("replacing the ledger", () => {
  const NAME = "Name of the ledger to replace";

  it("needs its name typed, and sends the state the preview saw", async () => {
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, archivedLedgerId: LEDGER_A, replaced: true });
    await setup();
    await check({ replace: true });
    expect(sentTo("preview")).toEqual([{ file: expect.any(File), name: "Copy", replaceLedgerId: LEDGER_A }]);
    const button = await screen.findByRole("button", { name: "Import and replace" });
    expect(screen.getByText(/Nothing is deleted/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(NAME), "personal");
    await userEvent.click(button);
    expect(await screen.findByText('Type "Personal", exactly as it is written.')).toBeInTheDocument();
    expect(sentTo("import")).toEqual([]);
    await userEvent.clear(screen.getByLabelText(NAME));
    await userEvent.type(screen.getByLabelText(NAME), "Personal");
    await userEvent.click(button);
    expect(await screen.findByRole("heading", { name: "Personal was replaced" })).toBeInTheDocument();
    expect(sentTo("import")).toEqual([{ file: expect.any(File), name: "Copy", ledgerId: expect.any(String), replaceLedgerId: LEDGER_A, expectedLastSeq: "14", confirm: "true" }]);
  });

  it("lists what the new ledger will not have, and says to set the lock again", async () => {
    await setup();
    await check({ replace: true });
    const list = within(await screen.findByRole("list", { name: "Not carried over" }));
    const items = list.getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toHaveLength(6);
    for (const [i, what] of [/period lock.*closed periods can be changed.*set it again/i, /balance assertions/i, /rate settings.*display currency/i, /other members.*roles/i, /audit history/i, /tags/i].entries()) expect(items[i]).toMatch(what);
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
    const count = BigInt(lastSeq).toLocaleString("en-US");
    expect(await screen.findByText(`Current ledger: ${count} entries · File: ${entries} entries`)).toBeInTheDocument();
    const warning = "The file has fewer entries than the current ledger; replacing will archive entries the file does not contain.";
    if (isWarned) expect(screen.getByText(warning)).toBeInTheDocument();
    else expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });

  it("explains that both ledgers are active when the old one had changed", async () => {
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, replaced: false });
    await setup();
    await check({ replace: true });
    await userEvent.type(await screen.findByLabelText(NAME), "Personal");
    await press("Import and replace");
    expect(await screen.findByRole("heading", { name: "Personal was not replaced" })).toBeInTheDocument();
    expect(screen.getByText(/Both ledgers are active/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the new ledger" })).toBeInTheDocument();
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
    await press("Import and replace");
    expect(await screen.findByText("This ledger is archived")).toBeInTheDocument();
    answers.import = (form) => Response.json({ ledgerId: form.ledgerId, archivedLedgerId: LEDGER_A, replaced: true });
    await press("Import and replace");
    expect(await screen.findByRole("heading", { name: "Personal was replaced" })).toBeInTheDocument();
    const [first, second] = sentTo("import");
    expect(second).toEqual(first);
  });
});
