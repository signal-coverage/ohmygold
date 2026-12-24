import { z } from "zod";
import { CATEGORY_NAME_MAX, categoryNameKey, isCategoryType, normalizeCategoryName } from "@/server/application/categories/consts";
import { commandPayload, parsePostCommand, type PostCommand } from "@/server/application/commands";
import { currencyCodesOf } from "@/server/application/context";
import { ValidationError } from "@/server/application/errors";
import { SYSTEM_ACCOUNT_SPECS, SYSTEM_ACCOUNT_OPENED_AT, fxClearingSpec, type SystemAccountSpec } from "@/server/application/system-keys";
import type { WorkbookIssue } from "@/server/application/workbook/errors";
import { collectIssues, type Issues } from "@/server/application/workbook/issues";
import { mapAccountRefs } from "@/server/application/workbook/keys";
import { ambiguityOf } from "@/server/application/workbook/parse-rows";
import type { AccountRow, CategoryRow, OperationRow, RateRow, RowPlace, WorkbookData } from "@/server/application/workbook/model";
import { META_LABELS, columnLabel, sheetLabel, systemLabel, valueLabel } from "@/server/application/workbook/schema";
import { RULE_VERSION, d, type Currency, type Decimal } from "@/server/domain";

export type PlannedOperation = { row: OperationRow } & (
  | { kind: "POST"; /** Account references are still keys. */ command: PostCommand }
  | { kind: "REVERSAL"; reverses: string; reason: string; effectiveAt: Date }
);

/** A workbook whose rows are consistent with each other, in the order they can be stored. */
export interface ImportPlan {
  /** The file's version of the accounts every ledger owns, by system key. */
  system: ReadonlyMap<string, AccountRow>;
  /** Every other account, parents first. */
  accounts: readonly AccountRow[];
  categories: readonly CategoryRow[];
  /** A rate comes after the one it corrects. */
  rates: readonly RateRow[];
  operations: readonly PlannedOperation[];
}

/**
 * Checks everything that can be told without posting: keys, links, currencies, and that each payload is a valid command
 * that agrees with its row. Whether the operations can be posted, and add up to the Journal, only replaying them tells.
 */
export function planImport(data: WorkbookData, catalog: readonly Currency[]): { plan: ImportPlan | undefined; issues: WorkbookIssue[] } {
  const { value, issues } = collectIssues((found) => planAll(data, catalog, found));
  return { plan: issues.length === 0 ? value : undefined, issues };
}

function planAll(data: WorkbookData, catalog: readonly Currency[], issues: Issues): ImportPlan | undefined {
  // Other posting rules explain every other difference, so they are reported alone.
  if (data.meta.ruleVersion !== RULE_VERSION) {
    issues.add({ sheet: "Meta", column: "Value", message: `el archivo se hizo con la versión ${data.meta.ruleVersion} de las reglas contables; solo se puede importar la versión ${RULE_VERSION}` });
    return undefined;
  }
  const currencies = checkCurrencies(data, catalog, issues);
  checkMeta(data, currencies, issues);
  const { system, accounts, known } = planAccounts(data, currencies, issues);
  const categories = planCategories(data.categories, issues);
  const rates = planRates(data.rates, currencies, issues);
  const operations = planOperations(data.operations, { accounts: known, categories, currencies }, issues);
  for (const { at, accountKey, currency } of data.journal) {
    if (!known.has(accountKey)) issues.add({ ...at, column: "AccountKey", message: unknownAccount(accountKey) });
    if (!currencies.has(currency)) issues.add({ ...at, column: "Currency", message: unknownCurrency(currency) });
  }
  return { system, accounts, categories: data.categories, rates, operations };
}

const MAX_TEXT_IN_MESSAGE = 64;
const quoted = (text: string): string => `"${text.length <= MAX_TEXT_IN_MESSAGE ? text : `${text.slice(0, MAX_TEXT_IN_MESSAGE)}…`}"`;
const unknownAccount = (key: string): string => `ninguna fila de ${sheetLabel("Accounts")} tiene la clave ${quoted(key)}`;
const unknownCurrency = (code: string): string => `la moneda ${quoted(code)} no está en la hoja ${sheetLabel("Currencies")}`;

/** Text columns take neither NUL nor half a surrogate pair. */
const isStorable = (text: string): boolean => !/\u0000|\p{Surrogate}/u.test(text);
const NOT_STORABLE = "contiene un carácter que no se puede guardar";

function checkText(issues: Issues, at: RowPlace, column: string, text: string, max: number): void {
  if (text.trim() === "") issues.add({ ...at, column, message: "es obligatorio" });
  else if (text.trim().length > max) issues.add({ ...at, column, message: `debe tener como máximo ${max} caracteres` });
  else if (!isStorable(text)) issues.add({ ...at, column, message: NOT_STORABLE });
}

/** `YYYY` below 1000 is a typing mistake, and the database reads the oldest of them differently. */
function checkInstant(issues: Issues, at: RowPlace, column: string, iso: string): void {
  if (new Date(iso).getUTCFullYear() < 1000) issues.add({ ...at, column, message: "no es una fecha posible" });
}

/** Amounts are stored with 38 digits, 18 of them decimals. */
const LIMIT = d(`1${"0".repeat(20)}`);
const fits = (value: Decimal): boolean => value.abs().lessThan(LIMIT);
const TOO_LARGE = "es demasiado grande: como máximo 20 dígitos antes del punto decimal";

/** Reports the second and later uses of a value within one namespace. */
function uniqueness(issues: Issues, what: string): (at: RowPlace, column: string, value: string) => boolean {
  const first = new Map<string, RowPlace>();
  return (at, column, value) => {
    const taken = first.get(value);
    if (taken === undefined) first.set(value, at);
    else issues.add({ ...at, column, message: `${what} ${quoted(value)} ya se usó en ${sheetLabel(taken.sheet)} fila ${taken.row}` });
    return taken === undefined;
  };
}

/** Orders rows so that each comes after the one it links to. Rows that lead back to themselves are reported and dropped. */
function linkedFirst<R extends { at: RowPlace; key: string }>(rows: readonly R[], linkOf: (row: R) => string | undefined, column: string, issues: Issues): R[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const placed = new Set<R>();
  const cyclic = new Set<R>();
  for (const row of rows) {
    const chain = new Set<R>();
    let next: R | undefined = row;
    while (next && !placed.has(next) && !cyclic.has(next) && !chain.has(next)) {
      chain.add(next);
      const link = linkOf(next);
      next = link === undefined ? undefined : byKey.get(link);
    }
    if (next && (chain.has(next) || cyclic.has(next))) {
      if (chain.has(next)) issues.add({ ...next.at, column, message: `${quoted(next.key)} vuelve a sí misma` });
      for (const r of chain) cyclic.add(r);
    } else {
      for (const r of [...chain].reverse()) placed.add(r);
    }
  }
  return [...placed];
}

/** The codes the file may use: rows of `Currencies` that agree with the application's catalog. */
function checkCurrencies(data: WorkbookData, catalog: readonly Currency[], issues: Issues): ReadonlySet<string> {
  const byCode = new Map(catalog.map((c) => [c.code, c]));
  const unique = uniqueness(issues, "el código");
  for (const { at, code, kind, scale } of data.currencies) {
    if (!unique(at, "Code", code)) continue;
    const known = byCode.get(code);
    if (!known) issues.add({ ...at, column: "Code", message: `${quoted(code)} no es una moneda de esta aplicación` });
    else if (known.kind !== kind) issues.add({ ...at, column: "Kind", message: `${code} es ${valueLabel(known.kind)} en esta aplicación` });
    else if (known.scale !== scale) issues.add({ ...at, column: "Scale", message: `${code} tiene ${known.scale} decimales en esta aplicación, no ${scale}` });
  }
  // A code reported above is not reported again wherever it is used.
  return new Set(data.currencies.map((c) => c.code));
}

function checkMeta({ meta }: WorkbookData, currencies: ReadonlySet<string>, issues: Issues): void {
  const report = (message: string) => issues.add({ sheet: "Meta", column: "Value", message });
  if (!currencies.has(meta.functionalCurrency)) report(`${META_LABELS.FunctionalCurrency}: ${unknownCurrency(meta.functionalCurrency)}`);
  if (!isStorable(meta.exportCode)) report(`${META_LABELS.ExportCode}: ${NOT_STORABLE}`);
}

function systemSpecs(currencies: ReadonlySet<string>): ReadonlyMap<string, SystemAccountSpec> {
  return new Map([...SYSTEM_ACCOUNT_SPECS, ...[...currencies].map(fxClearingSpec)].map((spec) => [spec.key, spec]));
}

function planAccounts(data: WorkbookData, currencies: ReadonlySet<string>, issues: Issues): { system: Map<string, AccountRow>; accounts: AccountRow[]; known: ReadonlySet<string> } {
  const rows = data.accounts;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const specs = systemSpecs(currencies);
  const system = new Map<string, AccountRow>();
  const uniqueKey = uniqueness(issues, "la clave");
  const uniqueSystem = uniqueness(issues, "la clave de sistema");

  for (const row of rows) {
    const { at } = row;
    const report = (column: string, message: string) => issues.add({ ...at, column, message });
    uniqueKey(at, "Key", row.key);
    if (!isStorable(row.key)) report("Key", NOT_STORABLE);
    checkText(issues, at, "Name", row.name, 120);
    checkText(issues, at, "Subtype", row.subtype, 60);
    if (row.currency !== undefined && !currencies.has(row.currency)) report("Currency", unknownCurrency(row.currency));

    if (row.systemKey !== undefined) {
      const spec = specs.get(row.systemKey);
      const shown = systemLabel(row.systemKey);
      if (!spec) {
        report("System", `${quoted(shown)} no es una cuenta que tenga todo libro; deje ${columnLabel("System")} vacío en sus propias cuentas`);
        continue;
      }
      if (uniqueSystem(at, "System", shown)) system.set(row.systemKey, row);
      if (row.kind !== spec.kind) report("Kind", `la cuenta de sistema ${quoted(shown)} es ${valueLabel(spec.kind)}`);
      if (row.currency !== spec.currency) report("Currency", spec.currency === undefined ? `la cuenta de sistema ${quoted(shown)} no tiene moneda` : `la cuenta de sistema ${quoted(shown)} es en ${spec.currency}`);
      if (row.openedAt !== SYSTEM_ACCOUNT_OPENED_AT) report("OpenedAt", `las cuentas de sistema están abiertas desde ${SYSTEM_ACCOUNT_OPENED_AT}`);
      if (row.status !== "OPEN") report("Status", "las cuentas de sistema no se pueden cerrar");
      if (row.parent !== undefined) report("Parent", "las cuentas de sistema no tienen cuenta superior");
      continue;
    }
    if (row.parent === undefined) continue;
    const parent = byKey.get(row.parent);
    if (!parent) report("Parent", unknownAccount(row.parent));
    else if (parent.systemKey !== undefined) report("Parent", `${quoted(row.parent)} es una cuenta de sistema y no puede tener subcuentas`);
    else if (parent.kind !== row.kind) report("Parent", `la cuenta superior debe ser de la misma clase: ${quoted(row.parent)} es ${valueLabel(parent.kind)}`);
  }
  const own = rows.filter((r) => r.systemKey === undefined);
  return { system, accounts: linkedFirst(own, (r) => r.parent, "Parent", issues), known: new Set(byKey.keys()) };
}

/** `key -> row`. A name is unique among the categories in use of one type, as it is for a user. */
function planCategories(rows: readonly CategoryRow[], issues: Issues): ReadonlyMap<string, CategoryRow> {
  const uniqueKey = uniqueness(issues, "la clave");
  const names = new Map<string, CategoryRow>();
  for (const row of rows) {
    const { at, key, type, status } = row;
    uniqueKey(at, "Key", key);
    if (!isStorable(key)) issues.add({ ...at, column: "Key", message: NOT_STORABLE });
    const name = normalizeCategoryName(row.name);
    checkText(issues, at, "Name", name, CATEGORY_NAME_MAX);
    if (status !== "ACTIVE") continue;
    const id = JSON.stringify([type, categoryNameKey(name)]);
    const first = names.get(id);
    if (first === undefined) names.set(id, row);
    else issues.add({ ...at, column: "Name", message: `ya hay una categoría activa de tipo ${valueLabel(type)} con este nombre en ${sheetLabel(first.at.sheet)} fila ${first.at.row}` });
  }
  return new Map(rows.map((r) => [r.key, r]));
}

function planRates(rows: readonly RateRow[], currencies: ReadonlySet<string>, issues: Issues): RateRow[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const uniqueKey = uniqueness(issues, "la clave");
  const corrected = new Map<string, RateRow>();
  for (const row of rows) {
    const { at } = row;
    const report = (column: string, message: string) => issues.add({ ...at, column, message });
    uniqueKey(at, "Key", row.key);
    for (const [column, code] of [["Base", row.base], ["Quote", row.quote]] as const) if (!currencies.has(code)) report(column, unknownCurrency(code));
    if (row.base === row.quote) report("Quote", "las dos monedas deben ser distintas");
    if (!fits(d(row.rate))) report("Rate", TOO_LARGE);
    checkText(issues, at, "Source", row.source, 60);
    checkInstant(issues, at, "EffectiveAt", row.effectiveAt);

    if (row.supersedes === undefined) continue;
    const target = byKey.get(row.supersedes);
    const earlier = corrected.get(row.supersedes);
    if (!target) report("Supersedes", `ninguna fila de ${sheetLabel("Rates")} tiene la clave ${quoted(row.supersedes)}`);
    else if (target.base !== row.base || target.quote !== row.quote || target.source.trim() !== row.source.trim()) report("Supersedes", `un tipo de cambio corrige otro del mismo par y fuente; ${quoted(target.key)} es distinto`);
    else if (earlier) report("Supersedes", `${quoted(target.key)} ya se corrigió en la fila ${earlier.at.row}`);
    else corrected.set(target.key, row);
  }
  return linkedFirst(rows, (r) => r.supersedes, "Supersedes", issues);
}

const reversalSchema = z.strictObject({
  type: z.literal("REVERSAL"),
  reversesOperationId: z.string().min(1),
  reason: z.string().trim().min(1).max(500),
  effectiveAt: z.iso.datetime(),
});

/** What an operation may name. */
interface Known {
  accounts: ReadonlySet<string>;
  categories: ReadonlyMap<string, CategoryRow>;
  currencies: ReadonlySet<string>;
}

function planOperations(rows: readonly OperationRow[], known: Known, issues: Issues): PlannedOperation[] {
  const all = new Map(rows.map((r) => [r.key, r]));
  const uniqueKey = uniqueness(issues, "la clave");
  const uniqueRef = uniqueness(issues, "la referencia");
  const uniquePlace = uniqueness(issues, "la posición");
  const above = new Map<string, OperationRow>();
  const reversed = new Map<string, OperationRow>();
  const replaced = new Map<string, OperationRow>();

  return rows.flatMap((row): PlannedOperation[] => {
    const { at } = row;
    const report = (column: string, message: string) => issues.add({ ...at, column, message });
    /** The operation a link names, if it is one that was posted before this row. */
    const linked = (column: "Reverses" | "Supersedes", key: string): OperationRow | undefined => {
      const target = above.get(key);
      if (!target) report(column, all.has(key) ? `${quoted(key)} debe estar más arriba que esta fila: las filas se registran en orden` : `ninguna fila de ${sheetLabel("Operations")} tiene la clave ${quoted(key)}`);
      return target;
    };

    const isNew = uniqueKey(at, "Key", row.key);
    if (!isStorable(row.key)) report("Key", NOT_STORABLE);
    if (row.ruleVersion !== RULE_VERSION) report("RuleVersion", `la operación se registró con la versión ${row.ruleVersion} de las reglas; solo se puede importar la versión ${RULE_VERSION}`);
    if (row.originalCreatedBy !== undefined) checkText(issues, at, "OriginalCreatedBy", row.originalCreatedBy, 200);
    checkInstant(issues, at, "EffectiveAt", row.effectiveAt);
    if (row.originalRecordedAt !== undefined) checkInstant(issues, at, "OriginalRecordedAt", row.originalRecordedAt);
    for (const place of row.lotOrder ?? []) if (!uniquePlace(at, "LotOrder", String(place))) break;

    let planned: PlannedOperation | undefined;
    if (row.type === "REVERSAL") {
      planned = planReversalRow(row, report);
      for (const [column, value] of [["ExternalRef", row.externalRef], ["EvidenceRef", row.evidenceRef], ["Supersedes", row.supersedes], ["Category", row.category], ["LotOrder", row.lotOrder]] as const) {
        if (value !== undefined) report(column, `debe quedar vacío en una ${valueLabel("REVERSAL")}`);
      }
      const target = row.reverses === undefined ? undefined : linked("Reverses", row.reverses);
      const earlier = target && reversed.get(target.key);
      if (row.reverses === undefined) report("Reverses", `es obligatorio en una ${valueLabel("REVERSAL")}`);
      else if (target?.type === "REVERSAL") report("Reverses", `${quoted(target.key)} es una anulación y no se puede anular`);
      else if (target && earlier) report("Reverses", `${quoted(target.key)} ya se anuló en la fila ${earlier.at.row}`);
      else if (target) reversed.set(target.key, row);
    } else {
      planned = planCommandRow(row, known, report);
      checkCategory(row, known.categories, report);
      if (row.reverses !== undefined) report("Reverses", `solo una ${valueLabel("REVERSAL")} anula otra operación`);
      if (row.externalRef !== undefined) uniqueRef(at, "ExternalRef", row.externalRef.trim());
      const target = row.supersedes === undefined ? undefined : linked("Supersedes", row.supersedes);
      const earlier = target && replaced.get(target.key);
      if (target && !reversed.has(target.key)) report("Supersedes", `${quoted(target.key)} no está anulada más arriba de esta fila; una corrección reemplaza una operación anulada`);
      else if (target && earlier) report("Supersedes", `${quoted(target.key)} ya se corrigió en la fila ${earlier.at.row}`);
      else if (target) replaced.set(target.key, row);
    }
    if (isNew) above.set(row.key, row);
    return planned ? [planned] : [];
  });
}

type Report = (column: string, message: string) => void;

/** The columns people read repeat what the payload says; one that disagrees means one of the two was edited alone. */
function compareWithPayload(report: Report, pairs: readonly (readonly [column: string, cell: string | undefined, payload: string | undefined])[]): void {
  for (const [column, cell, payload] of pairs) if (cell !== payload) report(column, `no coincide con la columna ${columnLabel("Payload")}, que dice ${payload === undefined ? "nada" : quoted(payload)}`);
}

const instantOf = (iso: string): string => new Date(iso).toISOString();

function planReversalRow(row: OperationRow, report: Report): PlannedOperation | undefined {
  const parsed = reversalSchema.safeParse(row.payload);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) report("Payload", `${issue.path.join(".") || "(raíz)"}: ${issue.message}`);
    return undefined;
  }
  const { reversesOperationId, reason, effectiveAt } = parsed.data;
  if (!isStorable(reason)) report("Payload", NOT_STORABLE);
  compareWithPayload(report, [
    ["Reverses", row.reverses, reversesOperationId],
    ["Description", row.description.trim(), reason],
    ["EffectiveAt", instantOf(row.effectiveAt), instantOf(effectiveAt)],
  ]);
  return { kind: "REVERSAL", row, reverses: reversesOperationId, reason, effectiveAt: new Date(effectiveAt) };
}

/** The rules of `requireCategory`, told at the cell; a deleted category is judged by the live movements under it, after posting. */
function checkCategory({ type, category }: OperationRow, categories: ReadonlyMap<string, CategoryRow>, report: Report): void {
  if (category === undefined) {
    if (isCategoryType(type)) report("Category", `es obligatoria en una operación de tipo ${valueLabel(type)}: escriba la clave de una fila de ${sheetLabel("Categories")}`);
    return;
  }
  const found = categories.get(category);
  if (!found) report("Category", `ninguna fila de ${sheetLabel("Categories")} tiene la clave ${quoted(category)}`);
  else if (!isCategoryType(type)) report("Category", `una operación de tipo ${valueLabel(type)} no lleva categoría; deje la celda vacía`);
  else if (found.type !== type) report("Category", `${quoted(category)} es una categoría de tipo ${valueLabel(found.type)}; este movimiento es de tipo ${valueLabel(type)}`);
}

function planCommandRow(row: OperationRow, { accounts, currencies }: Known, report: Report): PlannedOperation | undefined {
  if ("idempotencyKey" in row.payload) {
    report("Payload", "idempotencyKey: no forma parte del formato");
    return undefined;
  }
  for (const [path, text] of figuresOf(row.payload)) {
    const ambiguity = ambiguityOf(text);
    if (ambiguity) report("Payload", `${path}: ${ambiguity}`);
  }
  let command: PostCommand;
  try {
    command = parsePostCommand({ ...row.payload, idempotencyKey: `import:${row.key}` });
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    for (const message of error.issues) report("Payload", message);
    return undefined;
  }
  compareWithPayload(report, [
    ["Type", row.type, command.type],
    ["EffectiveAt", instantOf(row.effectiveAt), command.effectiveAt.toISOString()],
    ["Description", row.description.trim(), command.description],
    ["ExternalRef", row.externalRef?.trim(), command.externalRef],
    ["EvidenceRef", row.evidenceRef?.trim(), command.evidenceRef],
  ]);

  const unknown = new Set<string>();
  mapAccountRefs(command, (key) => {
    if (!accounts.has(key)) unknown.add(key);
    return key;
  });
  for (const key of unknown) report("Payload", unknownAccount(key));
  const overrides = command.rateOverrides ?? [];
  for (const code of new Set([...currencyCodesOf(command), ...overrides.flatMap((o) => [o.base, o.quote])])) if (!currencies.has(code)) report("Payload", unknownCurrency(code));

  const { texts, sums } = contentOf(commandPayload(command));
  if (!texts.every(isStorable)) report("Payload", NOT_STORABLE);
  const valued = overrides.map((o) => (sums.get(o.base) ?? d("0")).times(d(o.rate)));
  if (![...sums.values(), ...overrides.map((o) => d(o.rate)), ...valued].every(fits)) report("Payload", `un importe, un tipo de cambio o su producto ${TOO_LARGE}`);
  if (overrides.some((o) => d(o.rate).decimalPlaces() > 18)) report("Payload", "un tipo de cambio admite hasta 18 decimales");
  return { kind: "POST", row, command };
}

/** The amounts and rates of a payload as they are written, each with its path. */
function figuresOf(value: unknown, path: readonly string[] = []): [path: string, text: string][] {
  if (typeof value === "string") return ["amount", "rate"].includes(path.at(-1) ?? "") ? [[path.join("."), value]] : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => figuresOf(child, [...path, key]));
}

/** Every text of a payload, and the total of its amounts per currency. */
function contentOf(payload: unknown): { texts: string[]; sums: Map<string, Decimal> } {
  const texts: string[] = [];
  const sums = new Map<string, Decimal>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") texts.push(value);
    if (typeof value !== "object" || value === null) return;
    const { currency, amount } = value as { currency?: unknown; amount?: unknown };
    if (typeof currency === "string" && typeof amount === "string") sums.set(currency, (sums.get(currency) ?? d("0")).plus(d(amount)));
    Object.values(value).forEach(visit);
  };
  visit(payload);
  return { texts, sums };
}
