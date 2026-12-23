/** Version of the workbook layout (sheets and columns), independent of the posting rules' version. */
export const WORKBOOK_SCHEMA_VERSION = 1;

/** File names end in this; no other spreadsheet format is read or written. */
export const WORKBOOK_EXTENSION = ".xlsx";

/** Keys of the template's example rows start with this, so a file that still has them is refused instead of imported. */
export const EXAMPLE_PREFIX = "EXAMPLE";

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
 * The single source of the layout, shared by the writer and the reader. `Accounts` holds ASSET, LIABILITY and EQUITY
 * accounts, `Categories` INCOME and EXPENSE ones (a category is an account); `System` is the system key, blank otherwise.
 */
export const SHEETS: Readonly<Record<SheetName, SheetSpec>> = {
  Meta: { columns: ["Field", "Value"] },
  Currencies: { columns: ["Code", "Kind", "Scale"] },
  Accounts: { columns: ACCOUNT_COLUMNS },
  Categories: { columns: ACCOUNT_COLUMNS },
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

/**
 * Formula-injection guard. Text that starts with a formula trigger gets a leading `'`; text that already looks escaped
 * gets one more, which makes `unescapeCell` its exact inverse.
 */
export function escapeCell(text: string): string {
  return /^'*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Undoes `escapeCell`. A cell typed by hand without the escape, such as `-5`, is returned as it is. */
export function unescapeCell(text: string): string {
  return /^'+[=+\-@\t\r]/.test(text) ? text.slice(1) : text;
}

/** Columns that only take one of a few values: the writer offers them as dropdowns and the reader checks them. */
export const CHOICES = {
  Currencies: { Kind: ["FIAT", "CRYPTO"] },
  Accounts: { Kind: ["ASSET", "LIABILITY", "EQUITY"], Status: ["OPEN", "CLOSED"] },
  Categories: { Kind: ["INCOME", "EXPENSE"], Status: ["OPEN", "CLOSED"] },
  Rates: { SourceType: ["MANUAL", "IMPORTED", "API"] },
  Operations: { Type: ["OPENING_BALANCE", "INCOME", "EXPENSE", "TRANSFER", "CONVERSION", "ADJUSTMENT", "REVERSAL"] },
} as const;

/** Columns that hold a code from the `Currencies` sheet. */
export const CURRENCY_COLUMNS: Readonly<Partial<Record<SheetName, readonly string[]>>> = {
  Accounts: ["Currency"],
  Categories: ["Currency"],
  Rates: ["Base", "Quote"],
  Journal: ["Currency"],
};
