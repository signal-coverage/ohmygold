import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { inCodeNames, sampleWorkbook } from "@/server/application/testing/workbook";
import { buildTemplate } from "@/server/application/use-cases/build-template";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { SHEETS, sheetLabel, type SheetName } from "@/server/application/workbook/schema";
import { MAX_FILE_BYTES, MAX_INFLATED_BYTES, MAX_ROWS_PER_SHEET, MAX_SHEETS } from "@/server/infrastructure/excel/limits";
import { readWorkbook } from "@/server/infrastructure/excel/reader";
import { editZip, rawZip } from "@/server/infrastructure/excel/testing/zip";
import { writeWorkbook } from "@/server/infrastructure/excel/writer";

let sample: Uint8Array;
beforeAll(async () => {
  sample = await writeWorkbook(sampleWorkbook());
});

async function issuesOf(bytes: Uint8Array, filename = "ledger.xlsx"): Promise<readonly WorkbookIssue[]> {
  try {
    await readWorkbook(bytes, filename);
  } catch (error) {
    // By the code's ids, to match the helpers that damage the file; "comes back in the file's names" checks the rest.
    if (error instanceof WorkbookError) return error.issues.map(inCodeNames);
    throw error;
  }
  throw new Error("the file was accepted");
}
const wholeFile = (message: RegExp) => [{ sheet: "Archivo", message: expect.stringMatching(message) }];

/** The sample after a change made the way a person's spreadsheet program would save it. */
async function resaved(change: (workbook: ExcelJS.Workbook) => void): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  // exceljs would expand every dropdown range into 20,000 cells: slow, and the reader ignores them anyway.
  await workbook.xlsx.load(Buffer.from(sample) as never, { ignoreNodes: ["dataValidations"] } as never);
  change(workbook);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
const withCell = (sheet: SheetName, row: number, column: string, value: ExcelJS.CellValue) =>
  resaved((workbook) => (workbook.getWorksheet(sheetLabel(sheet))!.getRow(row).getCell(SHEETS[sheet].columns.indexOf(column) + 1).value = value));

/** Path of a sheet's XML inside the archives this suite produces, in `SHEETS` order. */
const partOf = (sheet: SheetName) => `xl/worksheets/sheet${Object.keys(SHEETS).indexOf(sheet) + 1}.xml`;
function editPart(part: string, edit: (xml: string) => string): Buffer {
  return editZip(sample, (parts) => {
    const before = parts.get(part)!;
    const after = edit(before);
    expect(after).not.toBe(before);
    parts.set(part, after);
  });
}
/** Replaces the whole `<c>` element at an address. */
const rawCell = (sheet: SheetName, address: string, cell: string) => editPart(partOf(sheet), (xml) => xml.replace(new RegExp(`<c r="${address}"[^>]*>.*?</c>`), cell));

/** The sample with one more shared string, and an Operations sheet of `rows` valid-looking rows that all use it in one column. */
function withRepeatedString(si: string, rows: number, column: "C" | "D" | "J" = "J"): Buffer {
  return editZip(sample, (parts) => {
    const strings = parts.get("xl/sharedStrings.xml")!;
    const index = strings.match(/<si>/g)!.length;
    parts.set("xl/sharedStrings.xml", strings.replace("</sst>", `<si>${si}</si></sst>`));
    const cells = { B: "Ingreso", C: "2026-03-10T11:00:00.000Z", D: "x", I: "1", J: "{}" };
    const body = Array.from({ length: rows }, (_, i) => {
      const row = i + 2;
      const rest = Object.entries(cells).map(([c, text]) => (c === column ? `<c r="${c}${row}" t="s"><v>${index}</v></c>` : `<c r="${c}${row}" t="str"><v>${text}</v></c>`));
      return `<row r="${row}"><c r="A${row}" t="str"><v>K${row}</v></c>${rest.join("")}</row>`;
    }).join("");
    const part = partOf("Operations");
    parts.set(part, parts.get(part)!.replace(/(<row r="1"[^]*?<\/row>)[^]*<\/sheetData>/, (_, header: string) => `${header}${body}</sheetData>`));
  });
}

async function timed<T>(work: () => Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  return { result: await work(), ms: performance.now() - start };
}

describe("a good file", () => {
  it("comes back exactly as it was written", async () => {
    expect(await readWorkbook(sample, "Ledger.XLSX")).toEqual(sampleWorkbook());
  });

  it("round-trips an exported ledger", async () => {
    const { world, ledgerId, post, commands } = await setupPostingWorld();
    await post(commands.opening({ amount: { currency: "ARS", amount: "50000" } }));
    await post(commands.conversion({ effectiveAt: "2026-03-10T11:00:00.000Z" }));
    const expense = await post(commands.expenseUsdc("0.333333", { description: "=1+1" }));
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: expense.operationId, idempotencyKey: "undo", reason: "-oops" });
    const { data, filename } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
    expect(await readWorkbook(await writeWorkbook(data), filename)).toEqual(data);
  });

  it("survives being opened and saved by another program", async () => {
    // The other program here is plain exceljs, which mangles control characters when it saves; everything else must hold.
    const expected = sampleWorkbook();
    const { operations, ...rest } = await readWorkbook(await resaved(() => {}), "x.xlsx");
    expect(rest).toEqual({ ...expected, operations: undefined });
    expect(operations.map((o) => ({ ...o, evidenceRef: undefined }))).toEqual(expected.operations.map((o) => ({ ...o, evidenceRef: undefined })));
  });

  it("reads formatted text and styled rows as their text", async () => {
    const bytes = await resaved((workbook) => {
      const sheet = workbook.getWorksheet("Cuentas")!;
      sheet.getRow(3).getCell(3).value = { richText: [{ text: "Bille", font: { bold: true } }, { text: "tera" }] };
      sheet.getRow(4).getCell(3).value = { text: "Linked", hyperlink: "https://example.com" };
      sheet.getRow(3).font = { italic: true };
    });
    expect((await readWorkbook(bytes, "x.xlsx")).accounts.slice(1, 3).map((a) => a.name)).toEqual(["Billetera", "Linked"]);
  });

  it("accepts numeric cells that hold exactly the number they show", async () => {
    const bytes = await resaved((workbook) => {
      workbook.getWorksheet("Control")!.getRow(2).getCell(3).value = -3;
      workbook.getWorksheet("Control")!.getRow(3).getCell(3).value = 0.5;
      workbook.getWorksheet("Control")!.getRow(3).getCell(4).value = 1200;
    });
    const data = await readWorkbook(bytes, "x.xlsx");
    expect(data.journal.map((j) => j.native)).toEqual(["-3", "0.5"]);
    expect(data.journal[1]!.functional).toBe("1200");
  });

  it("refuses the template until its examples are gone and its Meta is filled in", async () => {
    const template = buildTemplate();
    const issues = await issuesOf(await writeWorkbook(template, { template: true }));
    expect(issues.filter((i) => /fila de ejemplo/.test(i.message))).toHaveLength(8);
    expect(issues.map((i) => i.message)).toEqual(expect.arrayContaining(["Moneda funcional es obligatorio"]));

    const real = <T extends { key?: string; accountKey?: string }>(rows: T[]) => rows.filter((r) => !(r.key ?? r.accountKey)!.startsWith("EJEMPLO"));
    const filled = {
      ...template,
      meta: { ...template.meta, functionalCurrency: "ARS" },
      accounts: real(template.accounts),
      categories: real(template.categories),
      operations: real(template.operations),
      journal: real(template.journal),
    };
    expect(await readWorkbook(await writeWorkbook(filled, { template: true }), "x.xlsx")).toEqual(filled);
  }, 30_000);
});

describe("numeric cells", () => {
  it.each([0.1, 1e21, 12345678901234567890, 1200.55, -0.3, 1e-7])("rejects %d stored as a double, naming the cell", async (value) => {
    expect(await issuesOf(await withCell("Journal", 2, "Native", value))).toEqual([{ sheet: "Journal", row: 2, column: "Native", message: expect.stringMatching(/número.*texto/) }]);
    expect(await issuesOf(await withCell("Journal", 3, "Functional", value))).toEqual([{ sheet: "Journal", row: 3, column: "Functional", message: expect.stringMatching(/número.*texto/) }]);
  });

  it("quotes the refused number with a decimal comma", async () => {
    expect(await issuesOf(await withCell("Journal", 2, "Native", 1200.55))).toEqual([{ sheet: "Journal", row: 2, column: "Native", message: expect.stringContaining("tiene el número 1.200,55, que") }]);
  });

  it.each(["100.00000000000000001", "9007199254740993", "1234567890123456", "1E3", "0x10", "1200 "])("rejects %j in the file even when the double looks round", async (raw) => {
    expect(await issuesOf(rawCell("Journal", "C2", `<c r="C2"><v>${raw}</v></c>`))).toMatchObject([{ sheet: "Journal", row: 2, column: "Native" }]);
  });

  it("rejects dates, booleans and error values", async () => {
    expect(await issuesOf(await withCell("Accounts", 3, "OpenedAt", new Date("2026-01-01T00:00:00.000Z")))).toMatchObject([{ sheet: "Accounts", row: 3, column: "OpenedAt", message: expect.stringMatching(/2026-03-31/) }]);
    expect(await issuesOf(await withCell("Accounts", 3, "Name", true))).toMatchObject([{ sheet: "Accounts", row: 3, column: "Name", message: expect.stringMatching(/texto/) }]);
    expect(await issuesOf(await withCell("Accounts", 3, "Name", { error: "#N/A" }))).toMatchObject([{ sheet: "Accounts", row: 3, column: "Name", message: expect.stringMatching(/error/) }]);
  });
});

describe("formulas", () => {
  it("are rejected wherever they are, whatever value they last had", async () => {
    expect(await issuesOf(await withCell("Journal", 2, "Native", { formula: "600*2", result: 1200 }))).toEqual([{ sheet: "Journal", row: 2, column: "Native", message: expect.stringMatching(/fórmula/) }]);
    expect(await issuesOf(await withCell("Operations", 2, "Description", { formula: '"a"&"b"', result: "ab" }))).toMatchObject([{ sheet: "Operations", row: 2, column: "Description" }]);
    // Column "A": this sheet is free text, so the issue gives the letter.
    expect(await issuesOf(await withCell("Instructions", 4, "Instructions", { formula: "NOW()", result: 1 }))).toMatchObject([{ sheet: "Instructions", row: 4, column: "A", message: expect.stringMatching(/fórmula/) }]);
  });

  it("are recognised when they are empty or shared", async () => {
    for (const f of ["<f/>", '<f t="shared" si="0"/>', '<f t="array" ref="C2">1</f>']) {
      expect(await issuesOf(rawCell("Journal", "C2", `<c r="C2">${f}<v>1200</v></c>`))).toMatchObject([{ sheet: "Journal", row: 2, column: "Native", message: expect.stringMatching(/fórmula/) }]);
    }
  });
});

describe("files refused before any sheet is read", () => {
  it.each([
    ["an empty file", new Uint8Array(0), "ledger.xlsx", /vacío/],
    ["a renamed .csv", Buffer.from("Key,Name\nACC-1,Cash\n"), "ledger.xlsx", /no es de Excel/],
    ["a renamed .xls or an encrypted workbook", Buffer.from("d0cf11e0a1b11ae1", "hex"), "ledger.xlsx", /\.xls.*contraseña/],
    ["a truncated workbook", Buffer.from("PK\x03\x04 cut", "latin1"), "ledger.xlsx", /dañado/],
    ["a ZIP that is not a workbook", rawZip([{ name: "readme.txt", data: "hi" }]), "ledger.xlsx", /no es de Excel/],
  ])("refuses %s", async (_, bytes, filename, message) => {
    expect(await issuesOf(bytes, filename)).toEqual(wholeFile(message));
  });

  it.each(["ledger.xlsm", "ledger.xls", "ledger.csv", "ledger", "ledger.xlsx.exe", ""])("refuses the name %j even with good content", async (filename) => {
    expect(await issuesOf(sample, filename)).toEqual(wholeFile(/\.xlsx/));
  });

  it("refuses more than 5 MiB without looking inside", async () => {
    const big = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(MAX_FILE_BYTES)]);
    expect(await issuesOf(big)).toEqual(wholeFile(/5 MiB/));
  });

  it("refuses a zip bomb, honest or lying about its size", async () => {
    const bomb = Buffer.alloc(MAX_INFLATED_BYTES + 1, "<c/>");
    const parts = (declaredSize?: number) => {
      const kept: { name: string; data: string }[] = [];
      editZip(sample, (all) => kept.push(...[...all].filter(([name]) => name !== partOf("Journal")).map(([name, data]) => ({ name, data }))));
      return rawZip([...kept, { name: partOf("Journal"), data: bomb, ...(declaredSize !== undefined && { declaredSize }) }]);
    };
    expect(parts().length).toBeLessThan(MAX_FILE_BYTES);
    expect(await issuesOf(parts())).toEqual(wholeFile(/descomprimido/));
    expect(await issuesOf(parts(1000))).toEqual(wholeFile(/dañado/));
  });

  it("refuses a part that stands for more than one sheet, or for a sheet and the shared strings", async () => {
    const REPEATED = [{ sheet: "Archivo", message: expect.stringMatching(/dañado/) }];
    const padded = editZip(sample, (parts) => {
      parts.set(partOf("Tags"), parts.get(partOf("Tags"))!.replace("</worksheet>", `${" ".repeat(30 * 1024 * 1024)}</worksheet>`));
      const id = /<sheet [^>]*name="Etiquetas"[^>]*r:id="([^"]+)"/.exec(parts.get("xl/workbook.xml")!)![1]!;
      const copies = ["One", "Two"].map((name, i) => `<sheet name="${name}" sheetId="${90 + i}" r:id="${id}"/>`).join("");
      parts.set("xl/workbook.xml", parts.get("xl/workbook.xml")!.replace(/<sheet [^>]*name="Instrucciones"[^>]*\/>/, copies));
    });
    expect(padded.byteLength).toBeLessThan(100_000);
    const { result, ms } = await timed(() => issuesOf(padded));
    expect(result).toEqual(REPEATED);
    expect(ms).toBeLessThan(1_000);

    const both = editPart("xl/_rels/workbook.xml.rels", (xml) => xml.replace(/Target="sharedStrings.xml"/, 'Target="worksheets/sheet1.xml"'));
    expect(await issuesOf(both)).toEqual(REPEATED);
  });

  it("refuses macros hidden in an .xlsx", async () => {
    const macro = editZip(sample, (parts) => parts.set("xl/vbaProject.bin", "x"));
    expect(await issuesOf(macro)).toEqual(wholeFile(/macros/));
    const typed = editPart("[Content_Types].xml", (xml) => xml.replace("spreadsheetml.sheet.main+xml", "spreadsheetml.sheet.main+xml application/vnd.ms-excel.sheet.macroEnabled.main+xml"));
    expect(await issuesOf(typed)).toEqual(wholeFile(/macros/));
  });

  it("refuses links to other workbooks and data connections", async () => {
    for (const name of ["xl/externalLinks/externalLink1.xml", "xl/connections.xml"]) {
      expect(await issuesOf(editZip(sample, (parts) => parts.set(name, "<x/>")))).toEqual(wholeFile(/externos/));
    }
  });

  it("refuses too many sheets", async () => {
    const bytes = await resaved((workbook) => {
      while (workbook.worksheets.length <= MAX_SHEETS) workbook.addWorksheet(`Extra ${workbook.worksheets.length}`);
    });
    expect(await issuesOf(bytes)).toEqual(wholeFile(/11 hojas.*10/));
  });

  it("refuses a sheet with too many rows, naming it", async () => {
    const rows = Array.from({ length: MAX_ROWS_PER_SHEET + 1 }, (_, i) => `<row r="${i + 2}"/>`).join("");
    const bytes = editPart(partOf("Journal"), (xml) => xml.replace(/(<row r="1"[^]*?<\/row>)[^]*<\/sheetData>/, `$1${rows}</sheetData>`));
    expect(await issuesOf(bytes)).toEqual([{ sheet: "Journal", message: expect.stringMatching(/20,?000 filas/) }]);
  });

  it("refuses more cells than a workbook of this format can have", async () => {
    const cells = Array.from({ length: 100 }, (_, i) => `<c r="${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor(i / 26) - 1] ?? ""}${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i % 26]}#"/>`).join("");
    const rows = Array.from({ length: 5001 }, (_, i) => `<row r="${i + 2}">${cells.replaceAll("#", String(i + 2))}</row>`).join("");
    const bytes = editPart(partOf("Journal"), (xml) => xml.replace("</sheetData>", "").replace(/(<row r="1"[^]*?<\/row>)[^]*?(?=<dataValidations)/, `$1${rows}</sheetData>`));
    expect(await issuesOf(bytes)).toEqual(wholeFile(/demasiadas celdas/));
  });
});

describe("the layout", () => {
  it("comes back in the file's names: sheet and column of every problem", async () => {
    const bytes = await withCell("Journal", 2, "Native", 0.1);
    await expect(readWorkbook(bytes, "x.xlsx")).rejects.toMatchObject({ issues: [{ sheet: "Control", row: 2, column: "Saldo en su moneda" }] });
  });

  it("reports unknown and missing sheets and columns", async () => {
    const bytes = await resaved((workbook) => {
      workbook.addWorksheet("Notes");
      workbook.removeWorksheet(workbook.getWorksheet("Control")!.id);
      workbook.getWorksheet("Monedas")!.getRow(1).getCell(3).value = "Price";
    });
    expect(await issuesOf(bytes)).toEqual([
      { sheet: "Notes", message: expect.stringMatching(/hoja desconocida/) },
      { sheet: "Journal", message: expect.stringMatching(/falta/) },
      { sheet: "Currencies", row: 1, column: "Price", message: expect.stringMatching(/columna desconocida/) },
      { sheet: "Currencies", row: 1, column: "Scale", message: expect.stringMatching(/falta/) },
    ]);
  });

  it("reports duplicate keys and another schema version", async () => {
    expect(await issuesOf(await withCell("Accounts", 3, "Key", "ACC-1"))).toMatchObject([{ sheet: "Accounts", row: 3, column: "Key" }]);
    expect(await issuesOf(await withCell("Meta", 2, "Value", "1"))).toMatchObject([{ sheet: "Meta", row: 2, column: "Value", message: expect.stringMatching(/versión anterior.*\(formato 1\)/) }]);
    expect(await issuesOf(await withCell("Meta", 2, "Value", 1))).toMatchObject([{ sheet: "Meta", row: 2, message: expect.stringMatching(/versión anterior.*\(formato 1\)/) }]);
  });
});

describe("hostile XML", () => {
  it("ignores parts that would make a spreadsheet library expand huge ranges", async () => {
    const hostile = editZip(sample, (parts) => {
      parts.set(partOf("Journal"), parts.get(partOf("Journal"))!.replace("</sheetData>", '</sheetData><mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>').replace(/sqref="[^"]*"/, 'sqref="A1:XFD1048576"').replace(/<cols>/, '<cols><col min="1" max="999999999" width="5"/>'));
      parts.set("xl/workbook.xml", parts.get("xl/workbook.xml")!.replace("</sheets>", "</sheets><definedNames><definedName name=\"big\">Control!$A$1:$XFD$1048576</definedName></definedNames>"));
    });
    expect(await readWorkbook(hostile, "x.xlsx")).toEqual(sampleWorkbook());
  }, 10_000);

  it.each([
    ["a second sheetData", (xml: string) => xml.replace("</sheetData>", '</sheetData><mergeCells><mergeCell ref="A1:XFD1048576"/></mergeCells><sheetData></sheetData>')],
    ["a document type", (xml: string) => xml.replace("<worksheet", '<!DOCTYPE x [<!ENTITY a "b">]><worksheet')],
    ["CDATA, which the library would drop", (xml: string) => xml.replace("</sheetData>", '<row r="9"><c r="A9" t="inlineStr"><is><t><![CDATA[x]]></t></is></c></row></sheetData>')],
    ["a repeated row", (xml: string) => xml.replace("</sheetData>", '<row r="3"/></sheetData>')],
    ["a repeated cell", (xml: string) => xml.replace("</sheetData>", '<row r="9"><c r="A9"/><c r="A9"/></row></sheetData>')],
    ["a cell of another row", (xml: string) => xml.replace("</sheetData>", '<row r="9"><c r="A2"/></row></sheetData>')],
    ["a cell without an address", (xml: string) => xml.replace("</sheetData>", '<row r="9"><c/></row></sheetData>')],
    ["a string that does not exist", (xml: string) => xml.replace("</sheetData>", '<row r="9"><c r="A9" t="s"><v>99999</v></c></row></sheetData>')],
    ["unclosed XML", (xml: string) => xml.replace("</sheetData>", '<row r="9"></sheetData>')],
  ])("refuses %s", async (_, edit) => {
    expect(await issuesOf(editPart(partOf("Journal"), edit))).toEqual([{ sheet: expect.stringMatching(/Archivo|Journal/), message: expect.stringMatching(/dañado/) }]);
  });

  it("is not slowed down by a tag made of millions of characters", async () => {
    const bytes = editPart(partOf("Journal"), (xml) => xml.replace("</sheetData>", `<row ${"a".repeat(3_000_000)}/></sheetData>`));
    expect(await issuesOf(bytes)).toMatchObject([{ message: expect.stringMatching(/dañado/) }]);
  }, 5_000);

  it("refuses rows and columns far outside the format, which cost time to walk", async () => {
    const wide = editPart(partOf("Journal"), (xml) => xml.replace("</sheetData>", '<row r="9"><c r="XFD9" t="str"><v>x</v></c></row></sheetData>'));
    expect(await issuesOf(wide)).toEqual([{ sheet: "Journal", row: 9, column: "XFD", message: expect.stringMatching(/100 columnas/) }]);
    const tall = editPart(partOf("Journal"), (xml) => xml.replace("</sheetData>", '<row r="9999999"/></sheetData>'));
    expect(await issuesOf(tall)).toMatchObject([{ sheet: "Journal", message: expect.stringMatching(/dañado/) }]);
  });

  it("refuses text longer than a cell can hold", async () => {
    // Shared by any number of cells, so it is refused before any of them is read; text of the cell itself has a place.
    expect(await issuesOf(await withCell("Accounts", 3, "Name", "x".repeat(32_768)))).toEqual(wholeFile(/32,?767/));
    expect(await issuesOf(rawCell("Accounts", "C3", `<c r="C3" t="str"><v>${"x".repeat(32_768)}</v></c>`))).toMatchObject([{ sheet: "Accounts", row: 3, column: "Name", message: expect.stringMatching(/32,?767/) }]);
  });

  it("measures shared text by its characters, not by how XML spells them", async () => {
    const name = "&\u0001".repeat(16_000);
    const data = sampleWorkbook();
    const accounts = data.accounts.map((a, i) => (i === 1 ? { ...a, name } : a));
    expect((await readWorkbook(await writeWorkbook({ ...data, accounts }), "x.xlsx")).accounts[1]!.name).toBe(name);
  });
});

describe("small files that expand once they are read", () => {
  /** 32,710 characters that parse into 10,900 arrays. */
  const PAYLOAD = `<t>{"a":[${Array.from({ length: 10_900 }, () => "[]").join(",")}]}</t>`;

  it("refuses one long text repeated by thousands of cells, quickly and without holding it parsed", async () => {
    const bytes = withRepeatedString(PAYLOAD, 12_000);
    expect(bytes.byteLength).toBeLessThan(500_000);
    const before = process.memoryUsage().heapUsed;
    const { result, ms } = await timed(() => issuesOf(bytes));
    expect(result).toEqual(wholeFile(/demasiado texto/));
    expect(ms).toBeLessThan(5_000);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(300 * 1024 * 1024);
  }, 60_000);

  it.each([
    ["too long for a cell", 40_000, "x", "D", /32,?767/],
    ["just short enough for a cell", 32_000, "x", "D", /demasiado texto/],
    // In the date column: a blank description is allowed, so it would be accepted there.
    ["without any text", 40_000, "", "C", /es obligatorio/],
  ] as const)("joins a formatted text %s once, not once per cell", async (_, runs, text, column, message) => {
    const bytes = withRepeatedString(`<r><t>${text}</t></r>`.repeat(runs), 19_000, column);
    expect(bytes.byteLength).toBeLessThan(MAX_FILE_BYTES);
    const { result, ms } = await timed(() => issuesOf(bytes));
    expect(result[0]!.message).toMatch(message);
    expect(ms).toBeLessThan(2_000);
  }, 120_000);

  it("refuses payloads that are too much to parse even when the text itself fits", async () => {
    expect(await issuesOf(withRepeatedString(PAYLOAD, 1_000))).toEqual([{ sheet: "Operations", column: "Payload", message: expect.stringMatching(/16 MiB/) }]);
  }, 60_000);
});
