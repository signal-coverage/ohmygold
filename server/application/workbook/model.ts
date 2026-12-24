import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";
import type { AccountKind, ExchangeRate } from "@/server/domain";
import type { OperationType } from "@/server/application/commands";
import type { SheetName } from "@/server/application/workbook/schema";

// The content of a workbook, free of any file format. Rows name each other with local keys (`CTA-1`), never database
// ids. Amounts and rates are plain decimal text and dates are ISO text, exactly as the file holds them.

/** Where a row sits in the file, for error reporting. `row` is the spreadsheet row: the header is 1. */
export interface RowPlace {
  sheet: SheetName;
  row: number;
}

export interface WorkbookMeta {
  schemaVersion: number;
  /** Identifies this export; a copy remembers which export it came from. */
  exportCode: string;
  functionalCurrency: string;
  ruleVersion: number;
  exportedAt: string;
  /** Head of the source ledger's audit chain. Informational: the copy starts its own chain. */
  auditHead?: { seq: number; hash: string };
}

export interface CurrencyRow {
  at: RowPlace;
  code: string;
  kind: "FIAT" | "CRYPTO";
  scale: number;
}

export interface AccountRow {
  at: RowPlace;
  key: string;
  /** Key of the parent account. */
  parent?: string;
  name: string;
  kind: AccountKind;
  subtype: string;
  currency?: string;
  /** Local date `YYYY-MM-DD`. */
  openedAt: string;
  status: "OPEN" | "CLOSED";
  /** Set for the accounts every ledger owns (see `SYSTEM_KEYS`). */
  systemKey?: string;
}

/** A label movements are filed under. It is not an account: nothing posts to it. */
export interface CategoryRow {
  at: RowPlace;
  key: string;
  type: CategoryType;
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
  /** A deleted one is kept while a movement that is no longer in effect names it. */
  status: "ACTIVE" | "DELETED";
}

export interface RateRow {
  at: RowPlace;
  key: string;
  base: string;
  quote: string;
  /** Units of `quote` per unit of `base`. */
  rate: string;
  effectiveAt: string;
  source: string;
  sourceType: ExchangeRate["sourceType"];
  /** Key of the rate this one corrects. */
  supersedes?: string;
}

export interface OperationRow {
  at: RowPlace;
  key: string;
  type: OperationType | "REVERSAL";
  effectiveAt: string;
  description: string;
  externalRef?: string;
  evidenceRef?: string;
  /** Key of the operation this one mirrors; set for REVERSAL rows only. */
  reverses?: string;
  /** Key of the operation this one replaces (a correction). */
  supersedes?: string;
  ruleVersion: number;
  /** The validated command without its idempotency key, with local keys for ids and every rate it used made explicit. */
  payload: Record<string, unknown>;
  /** Key of the movement's current category. A REVERSAL row carries none: it takes its original's. */
  category?: string;
  originalRecordedAt?: string;
  originalCreatedBy?: string;
  /**
   * The lots the operation created, in the order it created them, each as its place among all the lots of the ledger.
   * FIFO breaks ties between lots acquired at one instant by lot id, and a copy has new ids: without the places it could
   * draw them in another order and book other costs. Blank means the order of the rows.
   */
  lotOrder?: number[];
  /** For people; the import ignores it. */
  summary?: string;
}

/** What one account must hold in one currency after the import. An account that moved in two currencies has two rows. */
export interface JournalRow {
  at: RowPlace;
  accountKey: string;
  currency: string;
  /** Debit positive. */
  native: string;
  functional: string;
}

export interface WorkbookData {
  meta: WorkbookMeta;
  currencies: CurrencyRow[];
  /** Every account, income and expense ones included. */
  accounts: AccountRow[];
  categories: CategoryRow[];
  rates: RateRow[];
  /** In the order they must be replayed. */
  operations: OperationRow[];
  journal: JournalRow[];
}
