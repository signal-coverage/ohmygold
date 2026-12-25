import { describe, expect, it, vi } from "vitest";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { MAX_ISSUES } from "@/server/application/workbook/issues";
import { MAX_PARSED_CHARS, parseRows, type ParseLimits, type RawSheet } from "@/server/application/workbook/parse-rows";
import { toRows } from "@/server/application/workbook/rows";
import { SHEETS, columnLabel, escapeCell, sheetLabel, type SheetName } from "@/server/application/workbook/schema";
import { sampleWorkbook } from "@/server/application/testing/workbook";

type Grids = Partial<Record<string, string[][]>>;

/** The sample as the reader would hand it over: header first, cells still escaped. Keyed by sheet id. */
function grids(): Grids {
  return Object.fromEntries(Object.entries(toRows(sampleWorkbook())).map(([name, rows]) => [name, [SHEETS[name as SheetName].columns.map(columnLabel), ...rows.map((r) => r.map(escapeCell))]]));
}
/** Sheets go under the names the file shows; a key that is no sheet id is taken as written. */
const toSheets = (all: Grids): RawSheet[] =>
  Object.entries(all).map(([name, rows]) => ({
    name: sheetLabel(name),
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

/** Where an issue points, in the names the file shows. */
const place = (sheet: SheetName, row: number, column: string) => ({ sheet: sheetLabel(sheet), row, column: columnLabel(column) });

describe("parseRows", () => {
  it("reads the Sistema column back into the stored keys, and takes any key a person chose", () => {
    const all = grids();
    all.Accounts![1]![SHEETS.Accounts.columns.indexOf("System")] = "Saldos iniciales";
    all.Accounts![2]![SHEETS.Accounts.columns.indexOf("System")] = "Cambio de moneda ETH";
    all.Accounts![2]![SHEETS.Accounts.columns.indexOf("Key")] = "mi billetera";
    const { accounts } = parseRows(toSheets(all));
    expect(accounts.map((a) => a.systemKey)).toEqual(["OPENING_BALANCES", "FX_CLEARING:ETH", undefined, "EXPENSES"]);
    expect(accounts[1]!.key).toBe("mi billetera");
  });

  it("reads the Spanish of the file into the codes of the application", () => {
    const all = grids();
    all.Accounts![2]![SHEETS.Accounts.columns.indexOf("Subtype")] = "Billetera cripto";
    const { accounts, categories, currencies, operations, meta } = parseRows(toSheets(all));
    expect(all.Currencies![1]).toEqual(["ARS", "Fiduciaria", "2"]);
    expect(all.Meta![1]).toEqual(["Versión de formato", "4"]);
    expect(currencies[0]!.kind).toBe("FIAT");
    expect(accounts[1]).toMatchObject({ kind: "ASSET", status: "OPEN", subtype: "CRYPTO_WALLET" });
    expect(all.Categories![1]).toEqual(["CAT-1", "Gasto", "'+Food", "Comida", "Naranja", "Activa"]);
    expect(categories[1]).toMatchObject({ type: "TRANSFER", icon: "other", colour: "neutral", status: "DELETED" });
    expect(operations.map((o) => o.category)).toEqual(["CAT-1", undefined]);
    expect(operations.map((o) => o.type)).toEqual(["EXPENSE", "REVERSAL"]);
    expect(meta.functionalCurrency).toBe("ARS");
  });

  it.each(["10.50", "1.505", "0.500", "1500.000", "1.5000"])("reads %j as the file format says: it is not a way to write thousands, or it is one no export writes", (text) => {
    expect(issuesWith("Journal", 2, "Native", text)).toEqual([]);
  });

  it("reads a blank description as none, which the payload is then checked against", () => {
    const all = grids();
    all.Operations![1]![SHEETS.Operations.columns.indexOf("Description")] = "";
    expect(parseRows(toSheets(all)).operations[0]!.description).toBe("");
  });

  it("is the inverse of toRows", () => {
    expect(parseRows(toSheets(grids()))).toEqual(sampleWorkbook());
  });

  it("finds columns by header, in any order, and skips blank rows without losing the row number", () => {
    const all = grids();
    all.Currencies = [["Decimales", "Código", "Tipo"], ["", "", ""], ["2", "ARS", "Fiduciaria"]];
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
    ["Currencies", 2, "Kind", "COIN", /Fiduciaria, Cripto/],
    ["Currencies", 2, "Kind", "FIAT", /Fiduciaria, Cripto/],
    ["Currencies", 2, "Scale", "19", /0 a 18/],
    ["Operations", 2, "LotOrder", "1, 2", /números enteros/],
    ["Operations", 2, "LotOrder", "0", /números enteros/],
    ["Accounts", 3, "Kind", "Resultado", /Activo, Pasivo, Capital, Ingreso, Gasto/],
    ["Accounts", 3, "Name", "", /obligatorio/],
    ["Accounts", 3, "Currency", "", /obligatorio en las cuentas de tipo Activo y Pasivo/],
    ["Accounts", 3, "OpenedAt", "2026-02-30", /2026-03-31/],
    ["Accounts", 3, "OpenedAt", "46023", /2026-03-31/],
    ["Accounts", 3, "Status", "abierta", /Abierta, Cerrada/],
    ["Categories", 2, "Status", "Abierta", /Activa, Eliminada/],
    ["Categories", 2, "Type", "Saldo inicial", /Gasto, Ingreso, Transferencia, Conversión/],
    ["Categories", 2, "Icon", "food", /Comida, Transporte/],
    ["Categories", 2, "Colour", "Rojo", /Naranja, Celeste/],
    ["Categories", 2, "Name", "", /obligatorio/],
    ["Journal", 2, "Native", "1,200.50", /número decimal simple/],
    ["Journal", 2, "Native", "1E+21", /número decimal simple/],
    ["Journal", 2, "Native", "1.200,50", /punto decimal y sin separador de miles/],
    ["Journal", 2, "Native", "1.500", /"1\.500" es ambiguo.*1500 si son mil.*1\.5 si/],
    ["Journal", 2, "Native", "-12.000", /"-12\.000" es ambiguo.*-12000.*-12\b/],
    ["Journal", 2, "Functional", "2.350", /es ambiguo.*2350.*2\.35\b/],
    ["Operations", 2, "EffectiveAt", "2026-03-09", /2026-03-31T15:00:00.000Z/],
    ["Operations", 2, "Type", "EXPENSE", /Saldo inicial, Ingreso, Gasto/],
    ["Operations", 2, "RuleVersion", "one", /número entero/],
    ["Operations", 2, "Payload", "{oops", /objeto JSON/],
    ["Operations", 2, "Payload", "[1]", /objeto JSON/],
    ["Operations", 2, "Reverses", "OP-2", /solo una Anulación/],
    ["Operations", 3, "Reverses", "", /obligatorio en una Anulación/],
    ["Journal", 2, "Native", "12.", /número decimal simple/],
    ["Journal", 2, "Functional", "", /obligatorio/],
    ["Meta", 4, "Value", "", /Moneda funcional es obligatorio/],
    ["Meta", 6, "Value", "yesterday", /Fecha de exportación/],
    ["Meta", 8, "Value", "zz", /un hash SHA-256/],
  ])("rejects %s row %i %s = %j", (sheet, row, column, text, message) => {
    expect(issuesWith(sheet, row, column, text)).toEqual([{ ...place(sheet, row, column), message: expect.stringMatching(message) }]);
  });

  it("rejects duplicate keys, naming the first use; categories have keys of their own", () => {
    expect(issuesWith("Accounts", 4, "Key", "ACC-1")).toEqual([{ ...place("Accounts", 4, "Key"), message: 'la clave "ACC-1" ya se usó en Cuentas fila 2' }]);
    expect(issuesWith("Categories", 3, "Key", "CAT-1")).toEqual([{ ...place("Categories", 3, "Key"), message: 'la clave "CAT-1" ya se usó en Categorías fila 2' }]);
    // Only the Category column names a category, so it may look like an account's.
    expect(issuesWith("Categories", 3, "Key", "ACC-1")).toEqual([]);
    expect(issuesWith("Operations", 3, "Key", "OP-1")).toMatchObject([place("Operations", 3, "Key")]);
    expect(issuesWith("Currencies", 3, "Code", "ARS")).toMatchObject([place("Currencies", 3, "Code")]);
    expect(issuesWith("Journal", 3, "AccountKey", "ACC-2")).toMatchObject([place("Journal", 3, "AccountKey")]);
  });

  it("refuses the template's example rows", () => {
    expect(issuesWith("Categories", 2, "Key", "EJEMPLO-CAT-1")).toEqual([{ ...place("Categories", 2, "Key"), message: expect.stringMatching(/fila de ejemplo.*bórrela/) }]);
    expect(issuesWith("Journal", 2, "AccountKey", "EJEMPLO-ACC-1")).toMatchObject([{ sheet: "Control", row: 2 }]);
  });

  it.each([
    ["3", "el archivo viene de una versión anterior de OhMyGold (formato 3) y no se puede importar; solo se lee el formato 4"],
    ["1", "el archivo viene de una versión anterior de OhMyGold (formato 1) y no se puede importar; solo se lee el formato 4"],
    ["5", "el archivo tiene la versión de formato 5; solo se puede leer la versión 4"],
    ["x", "el archivo tiene la versión de formato x; solo se puede leer la versión 4"],
  ])("reports only the version when the file says %j", (version, message) => {
    const all = grids();
    all.Meta![1]![1] = version;
    all["Tipos de cambio"] = [["Clave"]];
    delete all.Journal;
    expect(issuesOf(toSheets(all))).toEqual([{ ...place("Meta", 2, "Value"), message }]);
  });

  it("rejects unknown, repeated and missing sheets", () => {
    const all = grids();
    all.Notes = [["x"]];
    delete all.Journal;
    expect(issuesOf(toSheets(all))).toEqual([
      { sheet: "Notes", message: expect.stringMatching(/hoja desconocida; el archivo tiene Información, Monedas, Cuentas/) },
      { sheet: "Control", message: expect.stringMatching(/falta/) },
    ]);
    const twice = toSheets(grids());
    expect(issuesOf([...twice, twice[2]!])).toMatchObject([{ sheet: "Cuentas", message: expect.stringMatching(/más de una vez/) }]);
  });

  it("does not take the English names of the code, and reports them as the file writes them", () => {
    const sheets = [...toSheets(grids()), { name: "Accounts", rows: [] }];
    expect(issuesOf(sheets)).toEqual([{ sheet: "Accounts", message: expect.stringMatching(/hoja desconocida/) }]);
    const all = grids();
    all.Tags = [["Key", "Nombre"]];
    expect(issuesOf(toSheets(all))).toEqual([
      { sheet: "Etiquetas", row: 1, column: "Key", message: expect.stringMatching(/columna desconocida; la hoja tiene Clave, Nombre/) },
      { sheet: "Etiquetas", row: 1, column: "Clave", message: expect.stringMatching(/falta/) },
    ]);
  });

  it("rejects unknown, repeated and missing columns, and values without a header", () => {
    const all = grids();
    all.Journal = [
      ["Clave de cuenta", "Moneda", "Saldo en su moneda", "Saldo en su moneda", "Total"],
      ["ACC-2", "ETH", "1", "1", "1"],
    ];
    expect(issuesOf(toSheets(all))).toEqual([
      { ...place("Journal", 1, "Native"), message: expect.stringMatching(/más de una vez/) },
      { sheet: "Control", row: 1, column: "Total", message: expect.stringMatching(/columna desconocida/) },
      { ...place("Journal", 1, "Functional"), message: expect.stringMatching(/falta/) },
    ]);
    const stray = grids();
    stray.Journal![1]!.push("", "note");
    expect(issuesOf(toSheets(stray))).toEqual([{ sheet: "Control", row: 2, column: "F", message: expect.stringMatching(/no tiene encabezado/) }]);
  });

  it("rejects unknown, repeated and missing Meta fields", () => {
    const all = grids();
    all.Meta!.push(["Owner", "me"], ["Versión de reglas", "1"]);
    all.Meta!.splice(3, 1);
    expect(issuesOf(toSheets(all))).toMatchObject([
      { ...place("Meta", 8, "Field"), message: expect.stringMatching(/campo desconocido "Owner"/) },
      { ...place("Meta", 9, "Field"), message: expect.stringMatching(/"Versión de reglas" aparece más de una vez/) },
      { sheet: "Información", message: expect.stringMatching(/falta el campo "Moneda funcional"/) },
    ]);
  });

  it("reports the reader's own findings on any cell, ignored sheets included", () => {
    const sheets = toSheets(grids());
    const journal = sheets.find((s) => s.name === "Control")!;
    (journal.rows[1]!.cells as Map<number, unknown>).set(3, { problem: "is a formula" });
    sheets.push({ name: "Instrucciones", rows: [{ row: 5, cells: new Map([[2, { problem: "is a formula" }]]) }] });
    expect(issuesOf(sheets)).toEqual([
      { ...place("Journal", 2, "Native"), message: "is a formula" },
      { sheet: "Instrucciones", row: 5, column: "B", message: "is a formula" },
    ]);
  });

  it("collects issues from every sheet, up to a limit", () => {
    const all = grids();
    all.Accounts![1]![3] = "x";
    all.Journal![1]![2] = "y";
    expect(issuesOf(toSheets(all))).toHaveLength(2);
    all.Journal = [all.Journal![0]!, ...Array.from({ length: MAX_ISSUES * 2 }, (_, i) => [`K${i}`, "ARS", "bad", "0"])];
    const many = issuesOf(toSheets(all));
    expect(many).toHaveLength(MAX_ISSUES + 1);
    expect(many.at(-1)!.message).toMatch(/más problemas/);
  });

  it("counts the operations and the size of their payloads before parsing any", () => {
    const operations = (count: number, column: string, text: string) => {
      const all = grids();
      const row = all.Operations![1]!.map((cell, i) => (SHEETS.Operations.columns[i] === column ? text : cell));
      all.Operations = [all.Operations![0]!, ...Array.from({ length: count }, (_, i) => [`K${i}`, ...row.slice(1)])];
      return toSheets(all);
    };
    const parse = vi.spyOn(JSON, "parse");
    expect(issuesOf(operations(6, "Payload", "{oops"), { maxOperations: 5 })).toEqual([{ sheet: "Operaciones", message: "el archivo tiene 6 operaciones; se pueden importar como máximo 5 a la vez" }]);
    const tooMany = MAX_PARSED_CHARS / 1024 + 1;
    for (const column of ["Payload", "LotOrder"]) {
      expect(issuesOf(operations(tooMany, column, "1 ".repeat(512)))).toEqual([{ sheet: "Operaciones", column: "Datos", message: expect.stringMatching(/16 MiB/) }]);
    }
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    expect(issuesOf(operations(5, "Description", "fine"), { maxOperations: 5 }).filter((i) => i.column === undefined)).toEqual([]);
  });
});
