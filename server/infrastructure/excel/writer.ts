import ExcelJS from "exceljs";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { INSTRUCTIONS } from "@/server/application/workbook/instructions";
import type { WorkbookData } from "@/server/application/workbook/model";
import { MAX_PARSED_CHARS, TOO_MUCH_PAYLOAD } from "@/server/application/workbook/parse-rows";
import { toRows } from "@/server/application/workbook/rows";
import { CHOICES, CURRENCY_COLUMNS, SHEETS, SHEET_NAMES, escapeCell, type SheetName } from "@/server/application/workbook/schema";
import { MAX_CELL_CHARS, MAX_FILE_BYTES, MAX_ROWS_PER_SHEET, MAX_TEXT_CHARS } from "@/server/infrastructure/excel/limits";
import { TOO_MUCH_TEXT, WHOLE_FILE } from "@/server/infrastructure/excel/refuse";

const LAST_ROW = MAX_ROWS_PER_SHEET + 1;
const TEXT_FORMAT = "@";
const WIDE = new Set(["Instructions", "Payload", "Summary", "Description", "Value"]);

/** exceljs supports whole-range validations but leaves them out of its types. */
interface WithValidations {
  dataValidations: { add(range: string, validation: ExcelJS.DataValidation): void };
}

/**
 * Renders a workbook as `.xlsx`. Every cell is text, amounts and rates included, because an Excel number is a binary
 * double; whole columns are formatted as text so that what a person types stays text too. `template` only opens the
 * file on the instructions: the format is the same.
 */
export async function writeWorkbook(data: WorkbookData, opts: { template?: boolean } = {}): Promise<Uint8Array> {
  const rows: Record<SheetName, string[][]> = { ...toRows(data), Tags: [], Instructions: INSTRUCTIONS.map((line) => [line]) };
  const escaped = Object.fromEntries(SHEET_NAMES.map((name) => [name, rows[name].map((row) => row.map(escapeCell))])) as Record<SheetName, string[][]>;
  const issues = [...SHEET_NAMES.flatMap((name) => limitIssues(name, escaped[name])), ...totalIssues(escaped)];
  if (issues.length > 0) throw new WorkbookError(issues);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "OhMyGold";
  const order: readonly SheetName[] = opts.template ? ["Instructions", ...SHEET_NAMES.filter((name) => name !== "Instructions")] : SHEET_NAMES;
  // An empty Currencies sheet still needs a valid range; an export lists exactly its currencies, a template leaves room.
  const lastCurrencyRow = opts.template ? LAST_ROW : Math.max(2, data.currencies.length + 1);
  for (const name of order) {
    const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = SHEETS[name].columns.map((column) => ({ header: column, width: WIDE.has(column) ? 60 : 22, style: { numFmt: TEXT_FORMAT } }));
    sheet.getRow(1).font = { bold: true };
    // A blank cell is left out instead of written as empty text.
    for (const row of escaped[name]) sheet.addRow(row.map((text) => (text === "" ? null : encodeControls(text))));
    addDropdowns(sheet, name, `Currencies!$A$2:$A$${lastCurrencyRow}`);
  }

  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  if (bytes.byteLength > MAX_FILE_BYTES) throw new WorkbookError([{ sheet: "Operations", message: `the ledger is too large for one workbook (${MAX_FILE_BYTES / 1024 / 1024} MiB)` }]);
  return bytes;
}

function limitIssues(sheet: SheetName, rows: readonly string[][]): WorkbookIssue[] {
  if (rows.length > MAX_ROWS_PER_SHEET) return [{ sheet, message: `has ${rows.length} rows; a workbook holds at most ${MAX_ROWS_PER_SHEET} per sheet` }];
  return rows.flatMap((row, r) =>
    row.flatMap((text, c) => (text.length > MAX_CELL_CHARS ? [{ sheet, row: r + 2, column: SHEETS[sheet].columns[c]!, message: `is longer than the ${MAX_CELL_CHARS} characters a cell can hold` }] : [])),
  );
}

function totalIssues(rows: Record<SheetName, string[][]>): WorkbookIssue[] {
  const chars = (sheet: SheetName, counts: (column: string) => boolean = () => true) =>
    rows[sheet].reduce((sum, row) => row.reduce((total, text, c) => (counts(SHEETS[sheet].columns[c]!) ? total + text.length : total), sum), 0);
  if (chars("Operations", (column) => column === "Payload" || column === "LotOrder") > MAX_PARSED_CHARS) return [{ sheet: "Operations", column: "Payload", message: TOO_MUCH_PAYLOAD }];
  return SHEET_NAMES.reduce((sum, name) => sum + chars(name), 0) > MAX_TEXT_CHARS ? [{ sheet: WHOLE_FILE, message: TOO_MUCH_TEXT }] : [];
}

function addDropdowns(sheet: ExcelJS.Worksheet, name: SheetName, currencies: string): void {
  const { dataValidations } = sheet as unknown as WithValidations;
  const add = (column: string, formula: string) => {
    const letter = sheet.getColumn(SHEETS[name].columns.indexOf(column) + 1).letter;
    dataValidations.add(`${letter}2:${letter}${LAST_ROW}`, {
      type: "list",
      allowBlank: true,
      formulae: [formula],
      showErrorMessage: true,
      errorTitle: column,
      error: "Choose a value from the list.",
    });
  };
  const choices: Partial<Record<SheetName, Readonly<Record<string, readonly string[]>>>> = CHOICES;
  for (const [column, values] of Object.entries(choices[name] ?? {})) add(column, `"${values.join(",")}"`);
  for (const column of CURRENCY_COLUMNS[name] ?? []) add(column, currencies);
}

/**
 * Spreadsheet XML spells characters XML cannot hold as `_xHHHH_`. exceljs decodes that form but drops the characters
 * when writing, so it is done here, and text that merely looks like an escape gets its underscore escaped.
 */
function encodeControls(text: string): string {
  const code = (char: string) => `_x${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`;
  return text
    .replace(/_(?=x[0-9A-Fa-f]{4})/g, "_x005F_")
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, code);
}
