import ExcelJS from "exceljs";
import { WorkbookError } from "@/server/application/workbook/errors";
import type { WorkbookData } from "@/server/application/workbook/model";
import { parseRows, type ParseLimits, type RawCell, type RawSheet } from "@/server/application/workbook/parse-rows";
import { WORKBOOK_EXTENSION } from "@/server/application/workbook/schema";
import { MAX_CELLS, MAX_CELL_CHARS, MAX_COLUMNS, MAX_FILE_BYTES, MAX_ROWS_PER_SHEET, MAX_ROW_NUMBER, MAX_SHEETS, MAX_TEXT_CHARS } from "@/server/infrastructure/excel/limits";
import { DAMAGED, TOO_MUCH_TEXT, refuse } from "@/server/infrastructure/excel/refuse";
import { TagBudget, plainXml, scanTags } from "@/server/infrastructure/excel/xml";
import { openZip, storeZip, type OpenedZip } from "@/server/infrastructure/excel/zip";
import { figureText } from "@/server/domain/money/number-format";

const ZIP_SIGNATURE = Buffer.from("PK\x03\x04", "latin1");
/** Start of the container of a legacy `.xls` and of any password-protected Office file. */
const COMPOUND_FILE_SIGNATURE = Buffer.from("d0cf11e0", "hex");

const WORKBOOK_PART = "xl/workbook.xml";
const RELATIONSHIPS_PART = "xl/_rels/workbook.xml.rels";
const CONTENT_TYPES_PART = "[Content_Types].xml";

/**
 * Reads an uploaded `.xlsx`. The file is untrusted: its name, signature, size, archive directory, sheet count and row
 * counts are checked, in that order, before a single cell is interpreted, and exceljs never sees the upload itself but a
 * clean package holding only the cells (see `loadCells`). Throws a `WorkbookError` naming sheet, row and column.
 */
export async function readWorkbook(bytes: Uint8Array, filename: string, limits: ParseLimits = {}): Promise<WorkbookData> {
  checkFile(bytes, filename);
  const zip = openZip(bytes);
  refuseActiveContent(zip);
  const { sheets, sharedStrings } = listSheets(zip);

  const budget = new TagBudget();
  const counter = { cells: 0 };
  const scanned = sheets.map(({ name, part }) => scanSheet(name, zip.read(part), budget, counter));
  const strings = sharedStrings === undefined ? undefined : checkedStrings(zip.read(sharedStrings), budget);
  return parseRows(await loadCells(scanned, strings), limits);
}

function checkFile(bytes: Uint8Array, filename: string): void {
  if (!filename.toLowerCase().endsWith(WORKBOOK_EXTENSION)) refuse(`solo se pueden importar archivos ${WORKBOOK_EXTENSION}`);
  if (bytes.byteLength === 0) refuse("el archivo está vacío");
  const startsWith = (signature: Buffer) => signature.equals(bytes.subarray(0, signature.length));
  if (startsWith(COMPOUND_FILE_SIGNATURE)) refuse("el archivo es un libro .xls antiguo o está protegido con contraseña; guárdelo como .xlsx simple");
  if (!startsWith(ZIP_SIGNATURE)) refuse("el archivo no es de Excel, aunque su nombre lo diga");
  if (bytes.byteLength > MAX_FILE_BYTES) refuse(`el archivo supera los ${MAX_FILE_BYTES / 1024 / 1024} MiB`);
}

function refuseActiveContent(zip: OpenedZip): void {
  if (!zip.has(WORKBOOK_PART) || !zip.has(RELATIONSHIPS_PART) || !zip.has(CONTENT_TYPES_PART)) refuse(DAMAGED);
  const names = zip.names.join("\n");
  if (/vbaProject|macrosheets|activeX/i.test(names) || /macroEnabled|vbaProject/i.test(zip.read(CONTENT_TYPES_PART))) refuse("el archivo contiene macros; guárdelo como .xlsx simple");
  if (/externalLinks|connections\.xml|queryTables|embeddings/i.test(names)) refuse("el archivo tiene vínculos a datos externos; quítelos y guárdelo de nuevo");
}

/** The workbook's sheets in tab order, with the archive entries that hold them. */
function listSheets(zip: OpenedZip): { sheets: { name: string; part: string }[]; sharedStrings: string | undefined } {
  const budget = new TagBudget();
  const targets = new Map<string, { part: string; type: string }>();
  scanTags(plainXml(zip.read(RELATIONSHIPS_PART)), budget, (tag) => {
    if (tag.name !== "Relationship" || tag.kind === "close") return;
    const [id, target, type] = [tag.attribute("Id"), tag.attribute("Target"), tag.attribute("Type")];
    if (id === undefined || target === undefined || type === undefined) return;
    targets.set(id, { part: target.startsWith("/") ? target.slice(1) : `xl/${target}`, type: type.slice(type.lastIndexOf("/") + 1) });
  });

  const sheets: { name: string; part: string }[] = [];
  scanTags(plainXml(zip.read(WORKBOOK_PART)), budget, (tag) => {
    if (tag.name !== "sheet" || tag.kind === "close") return;
    const target = targets.get(tag.attribute("r:id") ?? "");
    const name = tag.attribute("name");
    if (!target || name === undefined || target.type !== "worksheet" || !zip.has(target.part)) refuse(DAMAGED);
    sheets.push({ name, part: target.part });
  });
  if (sheets.length === 0) refuse(DAMAGED);
  if (sheets.length > MAX_SHEETS) refuse(`el archivo tiene ${sheets.length} hojas; se permiten como máximo ${MAX_SHEETS}`);

  const sharedStrings = [...targets.values()].find((t) => t.type === "sharedStrings")?.part;
  if (sharedStrings !== undefined && !zip.has(sharedStrings)) refuse(DAMAGED);
  // Each use of a part is read, scanned and copied again: ten sheets on one part would cost ten times its size.
  const parts = [...sheets.map((sheet) => sheet.part), ...(sharedStrings === undefined ? [] : [sharedStrings])];
  if (new Set(parts).size !== parts.length) refuse(DAMAGED);
  return { sheets, sharedStrings };
}

interface ScannedSheet {
  name: string;
  /** The `<sheetData>` element and nothing else of the sheet. */
  sheetData: string;
  /** Text of the numeric cells as the file spells it; exceljs only keeps the rounded double. Keyed by address. */
  numbers: ReadonlyMap<string, string>;
  formulas: ReadonlySet<string>;
}

/**
 * Walks a sheet's raw XML once: enforces the row and cell limits, insists on rows and cells in strictly increasing
 * order (a repeated address would silently win over the first), and notes what exceljs would lose.
 */
function scanSheet(name: string, source: string, budget: TagBudget, counter: { cells: number }): ScannedSheet {
  const damaged = (): never => {
    throw new WorkbookError([{ sheet: name, message: DAMAGED }]);
  };
  const xml = plainXml(source);
  const numbers = new Map<string, string>();
  const formulas = new Set<string>();
  let start = -1;
  let end = -1;
  let rows = 0;
  let row = 0;
  let column = 0;
  let cell: { address: string; isNumber: boolean } | undefined;
  let valueStart = -1;

  scanTags(xml, budget, (tag) => {
    if (tag.name === "sheetData") {
      if (tag.kind !== "close") {
        if (start !== -1) damaged();
        start = tag.start;
      }
      if (tag.kind !== "open") {
        if (end !== -1) damaged();
        end = tag.end;
      }
      return;
    }
    if (start === -1 || end !== -1) return; // Outside the cells: never handed on, so never interpreted.

    if (tag.name === "row" && tag.kind !== "close") {
      if (++rows > MAX_ROWS_PER_SHEET + 1) throw new WorkbookError([{ sheet: name, message: `la hoja tiene más de ${MAX_ROWS_PER_SHEET} filas` }]);
      const number = /^[1-9]\d{0,6}$/.exec(tag.attribute("r") ?? "");
      if (!number || Number(number[0]) <= row || Number(number[0]) > MAX_ROW_NUMBER) damaged();
      row = Number(number![0]);
      column = 0;
      cell = undefined;
    } else if (tag.name === "c" && tag.kind !== "close") {
      if (++counter.cells > MAX_CELLS) refuse("el archivo es demasiado grande: tiene demasiadas celdas");
      const address = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(tag.attribute("r") ?? "");
      if (!address || Number(address[2]) !== row) return damaged();
      const index = columnIndex(address[1]!);
      if (index <= column) damaged();
      if (index > MAX_COLUMNS) throw new WorkbookError([{ sheet: name, row, column: address[1]!, message: `la hoja tiene valores más allá de sus primeras ${MAX_COLUMNS} columnas` }]);
      column = index;
      const type = tag.attribute("t");
      cell = { address: address[0], isNumber: type === undefined || type === "n" };
    } else if (tag.name === "f" && cell) {
      formulas.add(cell.address);
    } else if (tag.name === "v" && cell?.isNumber) {
      if (tag.kind === "open") valueStart = tag.end;
      else if (tag.kind === "close") numbers.set(cell.address, (numbers.get(cell.address) ?? "") + xml.slice(valueStart, tag.start));
    }
  });
  if (start === -1 || end === -1) damaged();
  return { name, sheetData: xml.slice(start, end), numbers, formulas };
}

const columnIndex = (letters: string): number => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

const TOO_LONG = `supera los ${MAX_CELL_CHARS} caracteres que admite una celda`;

/** Any number of cells may use a shared string, so one that no cell can hold refuses the file before exceljs sees it. */
function checkedStrings(source: string, budget: TagBudget): string {
  const xml = plainXml(source);
  let count = 0;
  let chars = 0;
  let textStart = -1;
  let isPhonetic = false; // Pronunciation hints are not part of the text.
  scanTags(xml, budget, (tag) => {
    if (tag.name === "si" && tag.kind !== "close") {
      if (++count > MAX_CELLS) refuse("el archivo es demasiado grande: tiene demasiadas celdas");
      chars = 0;
    } else if (tag.name === "rPh") isPhonetic = tag.kind === "open";
    else if (tag.name === "t" && tag.kind === "open") textStart = tag.end;
    else if (tag.name === "t" && tag.kind === "close" && !isPhonetic) {
      chars += textLength(xml.slice(textStart, tag.start));
      if (chars > MAX_CELL_CHARS) refuse(`un texto del archivo ${TOO_LONG}`);
    }
  });
  return xml;
}

/** Characters XML text stands for, never more than the real ones: `&amp;` and `_x000D_` are one each. */
const textLength = (xml: string): number => xml.replace(/&[^;&]*;/g, "&").replace(/_x[0-9A-F]{4}_/g, "_").length;

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONSHIPS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/**
 * Lets exceljs decode the cells from a package built here. An uploaded sheet may also carry merged ranges, defined
 * names, validations or column spans that cover the whole grid, and exceljs expands those cell by cell: a few bytes
 * would exhaust the server. Only `<sheetData>` and the shared strings go in, under names chosen here.
 */
async function loadCells(sheets: readonly ScannedSheet[], sharedStrings: string | undefined): Promise<RawSheet[]> {
  const ids = sheets.map((_, i) => i + 1);
  const workbook = new ExcelJS.Workbook();
  try {
    const clean = storeZip([
      [WORKBOOK_PART, `<workbook xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}"><sheets>${ids.map((id) => `<sheet name="s${id}" sheetId="${id}" r:id="r${id}"/>`).join("")}</sheets></workbook>`],
      [
        RELATIONSHIPS_PART,
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ids.map((id) => `<Relationship Id="r${id}" Type="${RELATIONSHIPS}/worksheet" Target="worksheets/sheet${id}.xml"/>`).join("")}</Relationships>`,
      ],
      ["xl/styles.xml", `<styleSheet xmlns="${MAIN}"><cellXfs count="1"><xf numFmtId="0"/></cellXfs></styleSheet>`],
      ...(sharedStrings === undefined ? [] : [["xl/sharedStrings.xml", sharedStrings] as const]),
      ...sheets.map((sheet, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${MAIN}">${sheet.sheetData}</worksheet>`] as const),
    ]);
    // exceljs types its input with an older Buffer.
    await workbook.xlsx.load(clean as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    refuse(DAMAGED); // exceljs reports broken XML and dangling references with messages of its own internals.
  }

  let chars = 0;
  const flat = new Map<object, string>();
  return sheets.map((sheet, i) => {
    const rows: { row: number; cells: Map<number, RawCell> }[] = [];
    workbook.getWorksheet(`s${i + 1}`)?.eachRow((row, number) => {
      const cells = new Map<number, RawCell>();
      row.eachCell((cell, column) => {
        const raw = rawCell(cell, sheet, flat);
        if ("text" in raw && (chars += raw.text.length) > MAX_TEXT_CHARS) refuse(TOO_MUCH_TEXT);
        cells.set(column, raw);
      });
      rows.push({ row: number, cells });
    });
    return { name: sheet.name, rows };
  });
}

/** `flat` remembers the text of each formatted string: every cell that uses a shared one holds the same object. */
function rawCell(cell: ExcelJS.Cell, sheet: ScannedSheet, flat: Map<object, string>): RawCell {
  if (sheet.formulas.has(cell.address)) return { problem: "es una fórmula; las fórmulas nunca se calculan: escriba el valor como texto" };
  switch (cell.type) {
    case ExcelJS.ValueType.String:
    case ExcelJS.ValueType.RichText: {
      const { value } = cell;
      const text = typeof value === "string" ? value : flatText(value as ExcelJS.CellRichTextValue, flat);
      return text.length > MAX_CELL_CHARS ? { problem: TOO_LONG } : { text };
    }
    case ExcelJS.ValueType.Number: {
      const written = sheet.numbers.get(cell.address) ?? "";
      const text = exactNumberText(written);
      return text === undefined ? { problem: `tiene el número ${quoted(written)}, que Excel puede haber redondeado: dé formato de texto a la celda y escríbalo de nuevo` } : { text };
    }
    case ExcelJS.ValueType.Error:
      return { problem: "tiene un valor de error de Excel" };
    default:
      return { problem: "debe ser texto" };
  }
}

/** The number Excel stored, as the person who typed it would write it. */
function quoted(written: string): string {
  return figureText(written.slice(0, 40));
}

function flatText(value: ExcelJS.CellRichTextValue, flat: Map<object, string>): string {
  let text = flat.get(value);
  if (text === undefined) flat.set(value, (text = value.richText.map((run) => run.text ?? "").join("")));
  return text;
}

/** Excel keeps 15 significant digits of what a person types; beyond them it stores zeros. */
const EXCEL_DIGITS = 15;

/**
 * The decimal text of a numeric cell, or undefined unless the binary double the file stands for is exactly that decimal.
 * 1200 and 0.5 are; 0.1 is not. The double is only compared, never used as an amount.
 */
function exactNumberText(written: string): string | undefined {
  if (!/^-?\d+(\.\d+)?$/.test(written) || written.replace(/\D/g, "").length > EXCEL_DIGITS) return undefined;
  const trimmed = (text: string) => (text.includes(".") ? text.replace(/\.?0+$/, "") : text);
  // 100 decimals spell out any double of this size in full.
  return trimmed(Number(written).toFixed(100)) === trimmed(written) ? trimmed(written) : undefined;
}
