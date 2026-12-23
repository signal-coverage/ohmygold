import { describe, expect, it, vi } from "vitest";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { MAX_ISSUES } from "@/server/application/workbook/issues";
import { MAX_PARSED_CHARS, parseRows, type ParseLimits, type RawSheet } from "@/server/application/workbook/parse-rows";
import { toRows } from "@/server/application/workbook/rows";
import { SHEETS, escapeCell, type SheetName } from "@/server/application/workbook/schema";
import { sampleWorkbook } from "@/server/application/testing/workbook";

type Grids = Partial<Record<string, string[][]>>;

/** The sample as the reader would hand it over: header first, cells still escaped. */
function grids(): Grids {
  return Object.fromEntries(Object.entries(toRows(sampleWorkbook())).map(([name, rows]) => [name, [[...SHEETS[name as SheetName].columns], ...rows.map((r) => r.map(escapeCell))]]));
}
const toSheets = (all: Grids): RawSheet[] =>
  Object.entries(all).map(([name, rows]) => ({
    name,
    rows: rows!.map((cells, r) => ({ row: r + 1, cells: new Map(cells.flatMap((text, c) => (text === "" ? [] : [[c + 1, { text }] as const]))) })),
  }));

function issuesOf(sheets: RawSheet[], limits?: ParseLimits): readonly WorkbookIssue[] {
  try {
    parseRows(sheets, limits);
  } catch (error) {
    if (error instanceof WorkbookError) return error.issues;
    throw error;
  }
  return [];
}
/** The issues after changing one cell of the sample; `row` is the spreadsheet row. */
function issuesWith(sheet: SheetName, row: number, column: string, text: string): readonly WorkbookIssue[] {
  const all = grids();
  all[sheet]![row - 1]![SHEETS[sheet].columns.indexOf(column)] = text;
  return issuesOf(toSheets(all));
}

describe("parseRows", () => {
  it("is the inverse of toRows", () => {
    expect(parseRows(toSheets(grids()))).toEqual(sampleWorkbook());
  });

  it("finds columns by header, in any order, and skips blank rows without losing the row number", () => {
    const all = grids();
    all.Currencies = [["Scale", "Code", "Kind"], ["", "", ""], ["2", "ARS", "FIAT"]];
    expect(parseRows(toSheets(all)).currencies).toEqual([{ at: { sheet: "Currencies", row: 3 }, code: "ARS", kind: "FIAT", scale: 2 }]);
  });

  it("accepts a file without the optional sheets and columns", () => {
    const all = grids();
    const keep = SHEETS.Operations.columns.filter((c) => !SHEETS.Operations.optionalColumns!.includes(c)).length;
    all.Operations = all.Operations!.map((row) => row.slice(0, keep));
    const { operations } = parseRows(toSheets(all));
    expect(operations[0]).not.toHaveProperty("summary");
    expect(operations[0]).not.toHaveProperty("originalCreatedBy");
  });

  it.each<[SheetName, number, string, string, RegExp]>([
    ["Currencies", 2, "Kind", "COIN", /FIAT, CRYPTO/],
    ["Currencies", 2, "Scale", "19", /0 to 18/],
    ["Operations", 2, "LotOrder", "1, 2", /whole numbers/],
    ["Operations", 2, "LotOrder", "0", /whole numbers/],
    ["Accounts", 3, "Kind", "EXPENSE", /ASSET, LIABILITY, EQUITY/],
    ["Accounts", 3, "Name", "", /required/],
    ["Accounts", 3, "Currency", "", /required for ASSET and LIABILITY/],
    ["Accounts", 3, "OpenedAt", "2026-02-30", /2026-03-31/],
    ["Accounts", 3, "OpenedAt", "46023", /2026-03-31/],
    ["Categories", 2, "Status", "open", /OPEN, CLOSED/],
    ["Rates", 2, "Rate", "1,200.50", /plain decimal/],
    ["Rates", 2, "Rate", "1E+21", /plain decimal/],
    ["Rates", 2, "Rate", "0", /greater than zero/],
    ["Rates", 2, "Rate", "-1", /greater than zero/],
    ["Rates", 2, "EffectiveAt", "2026-03-09", /2026-03-31T15:00:00.000Z/],
    ["Operations", 2, "Type", "PURCHASE", /OPENING_BALANCE/],
    ["Operations", 2, "RuleVersion", "one", /whole number/],
    ["Operations", 2, "Payload", "{oops", /JSON object/],
    ["Operations", 2, "Payload", "[1]", /JSON object/],
    ["Operations", 2, "Reverses", "OP-2", /only a REVERSAL/],
    ["Operations", 3, "Reverses", "", /required for a REVERSAL/],
    ["Journal", 2, "Native", "12.", /plain decimal/],
    ["Journal", 2, "Functional", "", /required/],
    ["Meta", 5, "Value", "", /Timezone is required/],
    ["Meta", 7, "Value", "yesterday", /ExportedAt/],
  ])("rejects %s row %i %s = %j", (sheet, row, column, text, message) => {
    expect(issuesWith(sheet, row, column, text)).toEqual([{ sheet, row, column, message: expect.stringMatching(message) }]);
  });

  it("rejects duplicate keys, naming the first use; accounts and categories share one namespace", () => {
    expect(issuesWith("Accounts", 4, "Key", "ACC-1")).toEqual([{ sheet: "Accounts", row: 4, column: "Key", message: 'the key "ACC-1" was already used in Accounts row 2' }]);
    expect(issuesWith("Categories", 2, "Key", "ACC-1")).toMatchObject([{ sheet: "Categories", row: 2, column: "Key" }]);
    expect(issuesWith("Rates", 3, "Key", "RATE-1")).toMatchObject([{ sheet: "Rates", row: 3, column: "Key" }]);
    expect(issuesWith("Operations", 3, "Key", "OP-1")).toMatchObject([{ sheet: "Operations", row: 3, column: "Key" }]);
    expect(issuesWith("Currencies", 3, "Code", "ARS")).toMatchObject([{ sheet: "Currencies", row: 3, column: "Code" }]);
    expect(issuesWith("Journal", 3, "AccountKey", "ACC-2")).toMatchObject([{ sheet: "Journal", row: 3, column: "AccountKey" }]);
  });

  it("refuses the template's example rows", () => {
    expect(issuesWith("Rates", 2, "Key", "EXAMPLE-RATE-1")).toEqual([{ sheet: "Rates", row: 2, column: "Key", message: expect.stringMatching(/example row.*delete/) }]);
    expect(issuesWith("Journal", 2, "AccountKey", "EXAMPLE-ACC-1")).toMatchObject([{ sheet: "Journal", row: 2 }]);
  });

  it("reports only the version when the file has another layout", () => {
    const all = grids();
    all.Meta![1]![1] = "2";
    all.Future = [["x"]];
    delete all.Rates;
    expect(issuesOf(toSheets(all))).toEqual([{ sheet: "Meta", row: 2, column: "Value", message: expect.stringMatching(/version 2.*version 1/) }]);
  });

  it("rejects unknown, repeated and missing sheets", () => {
    const all = grids();
    all.Notes = [["x"]];
    delete all.Journal;
    expect(issuesOf(toSheets(all))).toEqual([
      { sheet: "Notes", message: expect.stringMatching(/unknown sheet/) },
      { sheet: "Journal", message: expect.stringMatching(/missing/) },
    ]);
    const twice = toSheets(grids());
    expect(issuesOf([...twice, twice[2]!])).toMatchObject([{ sheet: "Accounts", message: expect.stringMatching(/more than once/) }]);
  });

  it("rejects unknown, repeated and missing columns, and values without a header", () => {
    const all = grids();
    all.Journal = [
      ["AccountKey", "Currency", "Native", "Native", "Total"],
      ["ACC-2", "ETH", "1", "1", "1"],
    ];
    expect(issuesOf(toSheets(all))).toEqual([
      { sheet: "Journal", row: 1, column: "Native", message: expect.stringMatching(/more than once/) },
      { sheet: "Journal", row: 1, column: "Total", message: expect.stringMatching(/unknown column/) },
      { sheet: "Journal", row: 1, column: "Functional", message: expect.stringMatching(/missing/) },
    ]);
    const stray = grids();
    stray.Journal![1]!.push("", "note");
    expect(issuesOf(toSheets(stray))).toEqual([{ sheet: "Journal", row: 2, column: "F", message: expect.stringMatching(/no column header/) }]);
  });

  it("rejects unknown, repeated and missing Meta fields", () => {
    const all = grids();
    all.Meta!.push(["Owner", "me"], ["Timezone", "UTC"]);
    all.Meta!.splice(3, 1);
    expect(issuesOf(toSheets(all))).toMatchObject([
      { sheet: "Meta", row: 9, column: "Field", message: expect.stringMatching(/unknown field "Owner"/) },
      { sheet: "Meta", row: 10, column: "Field", message: expect.stringMatching(/"Timezone" appears more than once/) },
      { sheet: "Meta", message: expect.stringMatching(/"FunctionalCurrency" is missing/) },
    ]);
  });

  it("reports the reader's own findings on any cell, ignored sheets included", () => {
    const sheets = toSheets(grids());
    const rates = sheets.find((s) => s.name === "Rates")!;
    (rates.rows[1]!.cells as Map<number, unknown>).set(4, { problem: "is a formula" });
    sheets.push({ name: "Instructions", rows: [{ row: 5, cells: new Map([[2, { problem: "is a formula" }]]) }] });
    expect(issuesOf(sheets)).toEqual([
      { sheet: "Rates", row: 2, column: "Rate", message: "is a formula" },
      { sheet: "Instructions", row: 5, column: "B", message: "is a formula" },
    ]);
  });

  it("collects issues from every sheet, up to a limit", () => {
    const all = grids();
    all.Rates![1]![3] = "x";
    all.Journal![1]![2] = "y";
    expect(issuesOf(toSheets(all))).toHaveLength(2);
    all.Journal = [all.Journal![0]!, ...Array.from({ length: MAX_ISSUES * 2 }, (_, i) => [`K${i}`, "ARS", "bad", "0"])];
    const many = issuesOf(toSheets(all));
    expect(many).toHaveLength(MAX_ISSUES + 1);
    expect(many.at(-1)!.message).toMatch(/more problems/);
  });

  it("counts the operations and the size of their payloads before parsing any", () => {
    const operations = (count: number, column: string, text: string) => {
      const all = grids();
      const row = all.Operations![1]!.map((cell, i) => (SHEETS.Operations.columns[i] === column ? text : cell));
      all.Operations = [all.Operations![0]!, ...Array.from({ length: count }, (_, i) => [`K${i}`, ...row.slice(1)])];
      return toSheets(all);
    };
    const parse = vi.spyOn(JSON, "parse");
    expect(issuesOf(operations(6, "Payload", "{oops"), { maxOperations: 5 })).toEqual([{ sheet: "Operations", message: "the file has 6 operations; at most 5 can be imported at once" }]);
    const tooMany = MAX_PARSED_CHARS / 1024 + 1;
    for (const column of ["Payload", "LotOrder"]) {
      expect(issuesOf(operations(tooMany, column, "1 ".repeat(512)))).toEqual([{ sheet: "Operations", column: "Payload", message: expect.stringMatching(/16 MiB/) }]);
    }
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    expect(issuesOf(operations(5, "Description", "fine"), { maxOperations: 5 }).filter((i) => i.column === undefined)).toEqual([]);
  });
});
