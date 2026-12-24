import { CATEGORY_COLOURS, CATEGORY_COLOUR_LABELS, CATEGORY_ICONS, CATEGORY_ICON_LABELS, CATEGORY_TYPES } from "@/server/application/categories/consts";
import { SYSTEM_KEYS, fxClearingKey } from "@/server/application/system-keys";

/** Version of the workbook layout (sheets and columns), independent of the posting rules' version. */
export const WORKBOOK_SCHEMA_VERSION = 3;

/** File names end in this; no other spreadsheet format is read or written. */
export const WORKBOOK_EXTENSION = ".xlsx";

/** Keys of the template's example rows start with this, so a file that still has them is refused instead of imported. */
export const EXAMPLE_PREFIX = "EJEMPLO";

export const SHEET_NAMES = ["Meta", "Currencies", "Accounts", "Categories", "Rates", "Operations", "Tags", "Journal", "Instructions"] as const;
export type SheetName = (typeof SHEET_NAMES)[number];

export interface SheetSpec {
  /** Header names, in the order they are written. */
  columns: readonly string[];
  /** Columns a file may leave out. */
  optionalColumns?: readonly string[];
  /** Sheets that carry no data to import may be missing. */
  optional?: boolean;
}

const ACCOUNT_COLUMNS = ["Key", "Parent", "Name", "Kind", "Subtype", "Currency", "OpenedAt", "Status", "System"] as const;

/**
 * The single source of the layout, shared by the writer and the reader. `Accounts` holds every account, income and
 * expense ones included; `System` is the system key, blank otherwise. `Categories` holds the labels of the movements,
 * which `Operations` names in its `Category` column.
 */
export const SHEETS: Readonly<Record<SheetName, SheetSpec>> = {
  Meta: { columns: ["Field", "Value"] },
  Currencies: { columns: ["Code", "Kind", "Scale"] },
  Accounts: { columns: ACCOUNT_COLUMNS },
  Categories: { columns: ["Key", "Type", "Name", "Icon", "Colour", "Status"] },
  Rates: { columns: ["Key", "Base", "Quote", "Rate", "EffectiveAt", "Source", "SourceType", "Supersedes"] },
  Operations: {
    columns: [
      "Key",
      "Type",
      "EffectiveAt",
      "Description",
      "ExternalRef",
      "EvidenceRef",
      "Reverses",
      "Supersedes",
      "RuleVersion",
      "Payload",
      "Category",
      "OriginalRecordedAt",
      "OriginalCreatedBy",
      "LotOrder",
      "Summary",
    ],
    optionalColumns: ["OriginalRecordedAt", "OriginalCreatedBy", "LotOrder", "Summary"],
  },
  Tags: { columns: ["Key", "Name"], optional: true },
  Journal: { columns: ["AccountKey", "Currency", "Native", "Functional"] },
  Instructions: { columns: ["Instructions"], optional: true },
};

const NEGATIVE_NUMBER = /^-\d+(\.\d+)?$/;

/**
 * Formula-injection guard. Text that starts with a formula trigger gets a leading `'`; text that already looks escaped
 * gets one more, which makes `unescapeCell` its exact inverse. A plain negative number cannot be a formula, so it is
 * left as a person reads it.
 */
export function escapeCell(text: string): string {
  if (NEGATIVE_NUMBER.test(text)) return text;
  return /^'*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Undoes `escapeCell`. A cell typed by hand without the escape, such as `-5`, is returned as it is. */
export function unescapeCell(text: string): string {
  return /^'+[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
}

/** Columns that only take one of a few values: the writer offers them as dropdowns and the reader checks them. */
export const CHOICES = {
  Currencies: { Kind: ["FIAT", "CRYPTO"] },
  Accounts: { Kind: ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"], Status: ["OPEN", "CLOSED"] },
  Categories: { Type: CATEGORY_TYPES, Icon: CATEGORY_ICONS, Colour: CATEGORY_COLOURS, Status: ["ACTIVE", "DELETED"] },
  Rates: { SourceType: ["MANUAL", "IMPORTED", "API"] },
  Operations: { Type: ["OPENING_BALANCE", "INCOME", "EXPENSE", "TRANSFER", "CONVERSION", "ADJUSTMENT", "REVERSAL"] },
} as const;

// The code names sheets, columns and values in English; the file and its issues show them in Spanish, translated by the
// writer, the parser and `shownIssue`. The `Payload` JSON stays in English.

const SHEET_LABELS: Readonly<Record<SheetName, string>> = {
  Meta: "Información",
  Currencies: "Monedas",
  Accounts: "Cuentas",
  Categories: "Categorías",
  Rates: "Tipos de cambio",
  Operations: "Operaciones",
  Tags: "Etiquetas",
  Journal: "Control",
  Instructions: "Instrucciones",
};

/** One name per column id: sheets that share a column show it the same way. */
const COLUMN_LABELS: Readonly<Record<string, string>> = {
  Field: "Campo",
  Value: "Valor",
  Code: "Código",
  Kind: "Tipo",
  Scale: "Decimales",
  Key: "Clave",
  Parent: "Cuenta superior",
  Name: "Nombre",
  Subtype: "Subtipo",
  Currency: "Moneda",
  OpenedAt: "Fecha de apertura",
  Status: "Estado",
  System: "Sistema",
  Base: "Moneda base",
  Quote: "Moneda cotizada",
  Rate: "Cotización",
  EffectiveAt: "Fecha",
  Source: "Fuente",
  SourceType: "Origen",
  Supersedes: "Reemplaza",
  Type: "Tipo",
  Description: "Descripción",
  ExternalRef: "Referencia externa",
  EvidenceRef: "Comprobante",
  Reverses: "Anula",
  RuleVersion: "Versión de reglas",
  Payload: "Datos",
  Category: "Categoría",
  Icon: "Icono",
  Colour: "Color",
  OriginalRecordedAt: "Registro original",
  OriginalCreatedBy: "Autor original",
  LotOrder: "Orden de lotes",
  Summary: "Resumen",
  AccountKey: "Clave de cuenta",
  Native: "Saldo en su moneda",
  Functional: "Saldo en moneda funcional",
  Instructions: "Instrucciones",
};

/** The fields of the `Meta` sheet. */
export const META_LABELS = {
  SchemaVersion: "Versión de formato",
  ExportCode: "Código de exportación",
  FunctionalCurrency: "Moneda funcional",
  RuleVersion: "Versión de reglas",
  ExportedAt: "Fecha de exportación",
  AuditHeadSeq: "Último registro de auditoría",
  AuditHeadHash: "Huella de auditoría",
} as const;
export type MetaField = keyof typeof META_LABELS;

/** Every value of `CHOICES`. */
const VALUE_LABELS: Readonly<Record<string, string>> = {
  FIAT: "Fiduciaria",
  CRYPTO: "Cripto",
  ASSET: "Activo",
  LIABILITY: "Pasivo",
  EQUITY: "Capital",
  INCOME: "Ingreso",
  EXPENSE: "Gasto",
  OPEN: "Abierta",
  CLOSED: "Cerrada",
  MANUAL: "Manual",
  IMPORTED: "Importado",
  API: "Automático",
  OPENING_BALANCE: "Saldo inicial",
  TRANSFER: "Transferencia",
  CONVERSION: "Conversión",
  ADJUSTMENT: "Ajuste",
  REVERSAL: "Anulación",
  ACTIVE: "Activa",
  DELETED: "Eliminada",
  ...CATEGORY_ICON_LABELS,
  ...CATEGORY_COLOUR_LABELS,
};

/** The subtypes the application itself offers or seeds; any other one is the user's own text and is not translated. */
const SUBTYPE_LABELS: Readonly<Record<string, string>> = {
  BANK: "Banco",
  CASH: "Efectivo",
  WALLET: "Billetera",
  EXCHANGE: "Exchange",
  CRYPTO_WALLET: "Billetera cripto",
  INVESTMENT: "Inversión",
  RECEIVABLE: "A cobrar",
  PAYABLE: "A pagar",
  CUSTOM: "Otro",
  SYSTEM: "Sistema",
};
const SUBTYPE_CODES: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(SUBTYPE_LABELS).map(([code, label]) => [label, code]));

/** The `Sistema` column. Kept apart from the account names, so renaming a default account does not change the format. */
const SYSTEM_LABELS: Readonly<Record<string, string>> = {
  [SYSTEM_KEYS.openingBalances]: "Saldos iniciales",
  [SYSTEM_KEYS.realizedFxGain]: "Ganancia por diferencia de cambio",
  [SYSTEM_KEYS.realizedFxLoss]: "Pérdida por diferencia de cambio",
  [SYSTEM_KEYS.rounding]: "Redondeo",
  [SYSTEM_KEYS.unreconciledDifference]: "Diferencia sin conciliar",
  [SYSTEM_KEYS.expenses]: "Gastos",
  [SYSTEM_KEYS.income]: "Ingresos",
};
const SYSTEM_CODES: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(SYSTEM_LABELS).map(([key, label]) => [label, key]));
/** The clearing accounts are one per currency, so the currency code follows both prefixes. */
const CLEARING_KEY = fxClearingKey("");
const CLEARING_LABEL = "Cambio de moneda ";

const lookup = (labels: Readonly<Record<string, string>>, id: string): string => (Object.hasOwn(labels, id) ? labels[id]! : id);

/** The name the file shows. Anything that is not a sheet, a column or a value of the format comes back as it is. */
export const sheetLabel = (sheet: string): string => lookup(SHEET_LABELS, sheet);
export const columnLabel = (column: string): string => lookup(COLUMN_LABELS, column);
export const valueLabel = (value: string): string => lookup(VALUE_LABELS, value);
export const subtypeLabel = (subtype: string): string => lookup(SUBTYPE_LABELS, subtype);
export const subtypeCode = (text: string): string => lookup(SUBTYPE_CODES, text);
export const systemLabel = (key: string): string => (key.startsWith(CLEARING_KEY) ? CLEARING_LABEL + key.slice(CLEARING_KEY.length) : lookup(SYSTEM_LABELS, key));
export const systemKeyOf = (text: string): string => (text.startsWith(CLEARING_LABEL) ? fxClearingKey(text.slice(CLEARING_LABEL.length)) : lookup(SYSTEM_CODES, text));

/** Columns that hold a code from the `Currencies` sheet. */
export const CURRENCY_COLUMNS: Readonly<Partial<Record<SheetName, readonly string[]>>> = {
  Accounts: ["Currency"],
  Rates: ["Base", "Quote"],
  Journal: ["Currency"],
};
