import { z } from "zod";
import { localDate } from "@/server/application/use-cases/reports-shared";
import { WorkbookError, type WorkbookIssue } from "@/server/application/workbook/errors";
import { collectIssues, type Issues } from "@/server/application/workbook/issues";
import type { AccountRow, CurrencyRow, JournalRow, OperationRow, RateRow, RowPlace, WorkbookData, WorkbookMeta } from "@/server/application/workbook/model";
import { CHOICES, EXAMPLE_PREFIX, SHEETS, SHEET_NAMES, WORKBOOK_SCHEMA_VERSION, unescapeCell, type SheetName } from "@/server/application/workbook/schema";

/** A cell as a file adapter found it: its text, or why it cannot be used. */
export type RawCell = { text: string } | { problem: string };

export interface RawSheet {
  name: string;
  /** Rows that have cells, the header included, with their 1-based spreadsheet numbers; `cells` is keyed by 1-based column. */
  rows: readonly { row: number; cells: ReadonlyMap<number, RawCell> }[];
}

export interface ParseLimits {
  /** Operations the caller has time for; the file is refused beyond them before any is interpreted. */
  maxOperations?: number;
}

/**
 * Total length of the cells that turn into objects (`Payload` and `LotOrder`), which take about 20 times their text in
 * memory at worst. A file can repeat one text in every row at no cost to itself, so its size says nothing about this.
 */
export const MAX_PARSED_CHARS = 16 * 1024 * 1024;
export const TOO_MUCH_PAYLOAD = `the payloads of all the operations add up to more than ${MAX_PARSED_CHARS / 1024 / 1024} MiB`;

const MAX_KEY_LENGTH = 64;
const DECIMAL = /^-?\d{1,38}(\.\d{1,18})?$/;
const instantText = z.iso.datetime();


/**
 * Turns the cells of a file into a `WorkbookData`, or throws a `WorkbookError` listing the problems by sheet, row and
 * column. It checks what one row or one sheet can tell: layout, types, required cells, duplicate keys. Whether keys
 * exist and operations can be posted is for the import to find out.
 */
export function parseRows(sheets: readonly RawSheet[], limits: ParseLimits = {}): WorkbookData {
  const { value, issues } = collectIssues((found) => parseAll(sheets, found, limits));
  if (value === undefined || issues.length > 0) throw new WorkbookError(issues);
  return value;
}

function parseAll(sheets: readonly RawSheet[], issues: Issues, limits: ParseLimits): WorkbookData | undefined {
  const byName = new Map(sheets.map((s) => [s.name, s]));
  const isKnown = (name: string): name is SheetName => (SHEET_NAMES as readonly string[]).includes(name);

  // Another layout version explains every other difference, so it is reported alone.
  const wrongVersion = versionIssue(byName.get("Meta"));
  if (wrongVersion) {
    issues.add(wrongVersion);
    return undefined;
  }

  const seen = new Set<string>();
  for (const { name } of sheets) {
    if (!isKnown(name)) issues.add({ sheet: name, message: `unknown sheet; a workbook has ${SHEET_NAMES.join(", ")}` });
    else if (seen.has(name)) issues.add({ sheet: name, message: "the sheet appears more than once" });
    seen.add(name);
  }
  for (const name of SHEET_NAMES) if (!byName.has(name) && !SHEETS[name].optional) issues.add({ sheet: name, message: "the sheet is missing" });

  const table = (name: SheetName): Row[] => tableOf(byName.get(name), name, issues);
  const accountKeys = new UniqueKeys();
  const rateKeys = new UniqueKeys();
  const operationKeys = new UniqueKeys();
  const currencyCodes = new UniqueKeys();
  const balances = new UniqueKeys();

  const meta = parseMeta(table("Meta"), byName.has("Meta"), issues);
  const currencies = table("Currencies").map((r): CurrencyRow => {
    const code = r.key("Code", currencyCodes);
    return { at: r.at, code, kind: r.choice("Kind", CHOICES.Currencies.Kind), scale: r.integer("Scale", 18) };
  });
  const accounts = table("Accounts").flatMap((r) => accountRow(r, CHOICES.Accounts.Kind, accountKeys));
  const categories = table("Categories").flatMap((r) => accountRow(r, CHOICES.Categories.Kind, accountKeys));
  const rates = table("Rates").flatMap((r) => rateRow(r, rateKeys));
  const operationRows = table("Operations");
  refuseTooMuchWork(operationRows, limits);
  const operations = operationRows.flatMap((r) => operationRow(r, operationKeys));
  table("Tags");
  const journal = table("Journal").flatMap((r) => journalRow(r, balances));
  if (byName.has("Instructions")) reportProblems(byName.get("Instructions")!, issues);

  return { meta, currencies, accounts, categories, rates, operations, journal };
}

/** Refuses the file outright, whatever else is wrong with it: going on to find out is what must not happen. */
function refuseTooMuchWork(rows: readonly Row[], { maxOperations = Infinity }: ParseLimits): void {
  if (rows.length > maxOperations) throw new WorkbookError([{ sheet: "Operations", message: `the file has ${rows.length} operations; at most ${maxOperations} can be imported at once` }]);
  const parsed = rows.reduce((sum, r) => sum + r.lengthOf("Payload") + r.lengthOf("LotOrder"), 0);
  if (parsed > MAX_PARSED_CHARS) throw new WorkbookError([{ sheet: "Operations", column: "Payload", message: TOO_MUCH_PAYLOAD }]);
}

const columnLetter = (n: number): string => (n > 26 ? columnLetter(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));

/** Free text whose content does not matter still must not hide a formula. */
function reportProblems(sheet: RawSheet, issues: Issues): void {
  for (const { row, cells } of sheet.rows) {
    for (const [column, cell] of cells) if ("problem" in cell) issues.add({ sheet: sheet.name, row, column: columnLetter(column), message: cell.problem });
  }
}

/** Looks for `SchemaVersion` in the first two columns without trusting the rest of the layout. */
function versionIssue(meta: RawSheet | undefined): WorkbookIssue | undefined {
  for (const { row, cells } of meta?.rows ?? []) {
    const [field, value] = [cells.get(1), cells.get(2)];
    if (!field || !("text" in field) || field.text !== "SchemaVersion" || !value || !("text" in value)) continue;
    const version = value.text.trim();
    if (version === String(WORKBOOK_SCHEMA_VERSION)) return undefined;
    return { sheet: "Meta", row, column: "Value", message: `the file has layout version ${version.slice(0, 20)}; only version ${WORKBOOK_SCHEMA_VERSION} can be read` };
  }
  return undefined; // A missing field is reported with the other Meta problems.
}

function tableOf(sheet: RawSheet | undefined, name: SheetName, issues: Issues): Row[] {
  if (!sheet) return [];
  const { columns, optionalColumns = [] } = SHEETS[name];
  const headers = new Map<number, string>();
  let broken = false;
  const headerIssue = (column: string, message: string) => {
    issues.add({ sheet: name, row: 1, column, message });
    broken = true;
  };
  for (const [index, cell] of sheet.rows.find((r) => r.row === 1)?.cells ?? []) {
    if ("problem" in cell) {
      headerIssue(columnLetter(index), cell.problem);
      continue;
    }
    const header = cell.text.trim();
    if (header === "") continue;
    if (!columns.includes(header)) headerIssue(header.slice(0, 50), `unknown column; the sheet has ${columns.join(", ")}`);
    else if ([...headers.values()].includes(header)) headerIssue(header, "the column appears more than once");
    else headers.set(index, header);
  }
  const present = new Set(headers.values());
  for (const column of columns) if (!present.has(column) && !optionalColumns.includes(column)) headerIssue(column, "the column is missing");
  if (broken) return [];

  return sheet.rows.flatMap(({ row, cells }) => {
    if (row === 1) return [];
    const byHeader = new Map<string, RawCell>();
    for (const [index, cell] of cells) {
      if ("text" in cell && cell.text.trim() === "") continue;
      const header = headers.get(index);
      if (header !== undefined) byHeader.set(header, cell);
      else issues.add({ sheet: name, row, column: columnLetter(index), message: "problem" in cell ? cell.problem : "the value has no column header" });
    }
    for (const [column, cell] of byHeader) if ("problem" in cell) issues.add({ sheet: name, row, column, message: cell.problem });
    return byHeader.size === 0 ? [] : [new Row({ sheet: name, row }, byHeader, issues)];
  });
}

class UniqueKeys {
  private readonly places = new Map<string, RowPlace>();
  /** The place that already uses the key, if any. */
  claim(key: string, at: RowPlace): RowPlace | undefined {
    const first = this.places.get(key);
    if (first === undefined) this.places.set(key, at);
    return first;
  }
}

/**
 * Typed access to one data row. A cell that cannot be read is reported once and yields a placeholder: `parseRows`
 * throws whenever anything was reported, so placeholders never leave this file.
 */
class Row {
  constructor(
    readonly at: RowPlace,
    private readonly cells: ReadonlyMap<string, RawCell>,
    private readonly issues: Issues,
  ) {}

  report(column: string, message: string): void {
    this.issues.add({ ...this.at, column, message });
  }

  isBlank(column: string): boolean {
    return !this.cells.has(column);
  }

  lengthOf(column: string): number {
    const cell = this.cells.get(column);
    return cell && "text" in cell ? cell.text.length : 0;
  }

  /** The cell's text as the user wrote it, or undefined when it is blank. */
  text(column: string): string | undefined {
    const cell = this.cells.get(column);
    return cell && "text" in cell ? unescapeCell(cell.text) : undefined;
  }

  /** Text of a cell that must not be blank. */
  required(column: string, message = "is required"): string {
    if (this.isBlank(column)) this.report(column, message);
    return this.text(column) ?? "";
  }

  /** Keys, codes and other machine-read text: surrounding spaces are never meant. */
  token(column: string): string | undefined {
    return this.text(column)?.trim();
  }

  private checked(column: string, isValid: (text: string) => boolean, message: string, isRequired = true): string {
    if (isRequired) this.required(column);
    const text = this.token(column);
    if (text !== undefined && !isValid(text)) this.report(column, message);
    return text ?? "";
  }

  choice<T extends string>(column: string, values: readonly T[]): T {
    return this.checked(column, (text) => (values as readonly string[]).includes(text), `must be one of ${values.join(", ")}`) as T;
  }

  integer(column: string, max: number): number {
    const text = this.checked(column, (t) => /^\d{1,15}$/.test(t) && Number(t) <= max, `must be a whole number from 0 to ${max}`);
    return Number(text);
  }

  instant(column: string): string {
    return this.checked(column, (t) => instantText.safeParse(t).success, "must be an instant such as 2026-03-31T15:00:00.000Z");
  }

  optionalInstant(column: string): string | undefined {
    return this.isBlank(column) ? undefined : this.instant(column);
  }

  date(column: string): string {
    return this.checked(column, (t) => localDate.safeParse(t).success, "must be a date such as 2026-03-31");
  }

  decimal(column: string): string {
    return this.checked(column, (t) => DECIMAL.test(t), "must be a plain decimal such as 1200.50, with at most 18 decimals");
  }

  positiveDecimal(column: string): string {
    const text = this.decimal(column);
    if (DECIMAL.test(text) && (text.startsWith("-") || !/[1-9]/.test(text))) this.report(column, "must be greater than zero");
    return text;
  }

  isExample(column: string): boolean {
    if (!this.token(column)?.startsWith(EXAMPLE_PREFIX)) return false;
    this.report(column, "is an example row of the template: delete it, or give it a key of your own");
    return true;
  }

  key(column: string, taken: UniqueKeys): string {
    const key = this.checked(column, (t) => t.length <= MAX_KEY_LENGTH, `must have at most ${MAX_KEY_LENGTH} characters`);
    const first = key === "" ? undefined : taken.claim(key, this.at);
    if (first) this.report(column, `the key "${key.slice(0, MAX_KEY_LENGTH)}" was already used in ${first.sheet} row ${first.row}`);
    return key;
  }
}

/** `{ [name]: value }` when there is a value, for optional properties. */
const optional = <K extends string, V>(name: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [name]: value } as { [P in K]?: V }));

function parseMeta(rows: readonly Row[], hasSheet: boolean, issues: Issues): WorkbookMeta {
  const required = ["SchemaVersion", "ExportCode", "FunctionalCurrency", "Timezone", "RuleVersion", "ExportedAt"];
  const known = [...required, "AuditHeadSeq", "AuditHeadHash"];
  const fields = new Map<string, Row>();
  for (const row of rows) {
    const field = row.required("Field").trim();
    if (field === "") continue;
    if (!known.includes(field)) row.report("Field", `unknown field "${field.slice(0, 50)}"`);
    else if (fields.has(field)) row.report("Field", `"${field}" appears more than once`);
    else fields.set(field, row);
  }
  if (hasSheet) for (const field of required) if (!fields.has(field)) issues.add({ sheet: "Meta", message: `the field "${field}" is missing` });

  const text = (field: string): string => fields.get(field)?.required("Value", `${field} is required`).trim() ?? "";
  const matching = (field: string, isValid: (value: string) => boolean, expected: string): string => {
    const row = fields.get(field);
    const value = text(field);
    if (row && value !== "" && !isValid(value)) row.report("Value", `${field} must be ${expected}`);
    return value;
  };
  const isInteger = (value: string) => /^\d{1,15}$/.test(value);

  const meta: WorkbookMeta = {
    schemaVersion: Number(text("SchemaVersion")),
    exportCode: matching("ExportCode", (v) => v.length <= 100, "at most 100 characters long"),
    functionalCurrency: text("FunctionalCurrency"),
    timezone: text("Timezone"),
    ruleVersion: Number(matching("RuleVersion", isInteger, "a whole number")),
    exportedAt: matching("ExportedAt", (v) => instantText.safeParse(v).success, "an instant such as 2026-03-31T15:00:00.000Z"),
  };
  if (!fields.has("AuditHeadSeq") && !fields.has("AuditHeadHash")) return meta;
  for (const field of ["AuditHeadSeq", "AuditHeadHash"]) if (!fields.has(field)) issues.add({ sheet: "Meta", message: `the field "${field}" is missing` });
  return {
    ...meta,
    auditHead: {
      seq: Number(matching("AuditHeadSeq", isInteger, "a whole number")),
      hash: matching("AuditHeadHash", (v) => /^[0-9a-f]{64}$/.test(v), "a SHA-256 hash"),
    },
  };
}

function accountRow(r: Row, kinds: readonly AccountRow["kind"][], keys: UniqueKeys): AccountRow[] {
  if (r.isExample("Key")) return [];
  const row: AccountRow = {
    at: r.at,
    key: r.key("Key", keys),
    ...optional("parent", r.token("Parent")),
    name: r.required("Name"),
    kind: r.choice("Kind", kinds),
    subtype: r.required("Subtype"),
    ...optional("currency", r.token("Currency")),
    openedAt: r.date("OpenedAt"),
    status: r.choice("Status", CHOICES.Accounts.Status),
    ...optional("systemKey", r.token("System")),
  };
  if ((row.kind === "ASSET" || row.kind === "LIABILITY") && r.isBlank("Currency")) r.report("Currency", "is required for ASSET and LIABILITY accounts");
  return [row];
}

function rateRow(r: Row, keys: UniqueKeys): RateRow[] {
  if (r.isExample("Key")) return [];
  return [
    {
      at: r.at,
      key: r.key("Key", keys),
      base: r.required("Base").trim(),
      quote: r.required("Quote").trim(),
      rate: r.positiveDecimal("Rate"),
      effectiveAt: r.instant("EffectiveAt"),
      source: r.required("Source"),
      sourceType: r.choice("SourceType", CHOICES.Rates.SourceType),
      ...optional("supersedes", r.token("Supersedes")),
    },
  ];
}

function operationRow(r: Row, keys: UniqueKeys): OperationRow[] {
  if (r.isExample("Key")) return [];
  const type = r.choice("Type", CHOICES.Operations.Type);
  if (type === "REVERSAL" && r.isBlank("Reverses")) r.report("Reverses", "is required for a REVERSAL: the key of the operation it reverses");
  if ((CHOICES.Operations.Type as readonly string[]).includes(type) && type !== "REVERSAL" && !r.isBlank("Reverses")) r.report("Reverses", "only a REVERSAL reverses another operation");
  return [
    {
      at: r.at,
      key: r.key("Key", keys),
      type,
      effectiveAt: r.instant("EffectiveAt"),
      description: r.required("Description"),
      ...optional("externalRef", r.text("ExternalRef")),
      ...optional("evidenceRef", r.text("EvidenceRef")),
      ...optional("reverses", r.token("Reverses")),
      ...optional("supersedes", r.token("Supersedes")),
      ruleVersion: r.integer("RuleVersion", 1_000_000),
      payload: payloadOf(r),
      ...optional("originalRecordedAt", r.optionalInstant("OriginalRecordedAt")),
      ...optional("originalCreatedBy", r.text("OriginalCreatedBy")),
      ...optional("lotOrder", lotOrderOf(r)),
      ...optional("summary", r.text("Summary")),
    },
  ];
}

function lotOrderOf(r: Row): number[] | undefined {
  const text = r.token("LotOrder");
  if (text === undefined) return undefined;
  const places = text.split(/\s+/);
  if (!places.every((p) => /^[1-9]\d{0,8}$/.test(p))) r.report("LotOrder", "must be whole numbers from 1 separated by spaces");
  return places.map(Number);
}

function payloadOf(r: Row): Record<string, unknown> {
  r.required("Payload");
  const text = r.text("Payload");
  if (text === undefined) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Reported below: the parser's own message quotes the cell.
  }
  r.report("Payload", "must be a JSON object");
  return {};
}

function journalRow(r: Row, balances: UniqueKeys): JournalRow[] {
  if (r.isExample("AccountKey")) return [];
  const accountKey = r.required("AccountKey").trim();
  const currency = r.required("Currency").trim();
  const first = balances.claim(JSON.stringify([accountKey, currency]), r.at);
  if (first) r.report("AccountKey", `the balance of "${accountKey.slice(0, MAX_KEY_LENGTH)}" in ${currency.slice(0, 16)} was already given in row ${first.row}`);
  return [{ at: r.at, accountKey, currency, native: r.decimal("Native"), functional: r.decimal("Functional") }];
}
