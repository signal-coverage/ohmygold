import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";
import type { Account, AccountKind, Currency, Decimal, ExchangeRate, Lot, LotTake, PostedEntry } from "@/server/domain";

// The write side's boundary with persistence. Use cases depend on these types only; `server/infrastructure`
// implements them with Prisma and `testing/memory-store.ts` with plain arrays. Both must pass `runStoreContract`.

export type Role = "OWNER" | "EDITOR" | "VIEWER";
export type LedgerStatus = "ACTIVE" | "ARCHIVED";

export interface Actor {
  readonly userId: string;
}
export interface Clock {
  /** Millisecond precision: that is what the database keeps. */
  now(): Date;
  /** The caller's wall clock, written as if UTC: what "now" means to the dates of the books. */
  wallNow(): Date;
}
export interface Ids {
  newId(): string;
}

/**
 * `read` sees a stable snapshot. `write` locks the ledger first (R16) and requires OWNER or EDITOR.
 * `create` is only for a ledger that does not exist yet: nobody is a member, so there is nothing to check or lock.
 * `member` is a write that any member may run, a VIEWER and an archived ledger included, and it takes no ledger lock:
 * it only changes the actor's own presentation settings (`members.setDisplayCurrency`) and never the journal (R8).
 */
export type LedgerMode = "read" | "write" | "create" | "member";

export interface LedgerScope {
  ledgerId: string;
  actor: Actor;
  mode: LedgerMode;
}

export interface RunOptions {
  /** Whole-ledger reads that must see one consistent state (the integrity check). */
  isolation?: "REPEATABLE_READ_READ_ONLY";
  /**
   * Runs everything a real run would, the database's checks at commit included, then rolls back and still returns the
   * result of `fn`. Errors propagate as in a real run.
   */
  dryRun?: boolean;
}

/** What a user sees of a ledger before choosing one. */
export interface LedgerSummary {
  id: string;
  name: string;
  /** Code of the functional currency. */
  functionalCurrency: string;
  status: LedgerStatus;
  role: Role;
  /** Local date `YYYY-MM-DD`. */
  lockedThrough?: string;
}

export interface UnitOfWork {
  /** The ledgers the actor is a member of, archived ones included, ordered by name then id. Needs no ledger scope. */
  listLedgers(actor: Actor): Promise<LedgerSummary[]>;
  /**
   * Runs `fn` in one atomic unit: everything it writes is committed, or nothing is when `fn` or the commit throws.
   * Throws `NotAMemberError` when the actor is not a member (read and write) and `ForbiddenError` for a VIEWER writing.
   */
  run<T>(scope: LedgerScope, fn: (tx: LedgerTx) => Promise<T>, opts?: RunOptions): Promise<T>;
}

export interface LedgerRecord {
  id: string;
  name: string;
  functional: Currency;
  /** Local date `YYYY-MM-DD`; entries on or before it are closed (R12). */
  lockedThrough?: string;
  status: LedgerStatus;
  lastSeq: number;
  defaultRateSource: string;
  rateMaxAgeDays: number;
  /** Export the ledger was imported from, if any. */
  sourceExportCode?: string;
}

/** An account with the chart-of-accounts fields the domain `Account` leaves out. */
export interface AccountInfo extends Account {
  subtype: string;
  parentId?: string;
  systemKey?: string;
}

export interface MemberInfo {
  userId: string;
  role: Role;
  /** Code of the currency this member prefers reports in; absent means the ledger's functional currency. */
  displayCurrency?: string;
}

export interface NewLedger {
  id: string;
  name: string;
  /** Code of a system catalog currency. */
  functionalCurrency: string;
  sourceExportCode?: string;
}

/** A workbook that became a ledger. */
export interface ImportRecord {
  id: string;
  /** Code of the export the workbook came from. */
  exportCode: string;
  /** SHA-256 of the file, lowercase hex. */
  fileHash: string;
  importedAt: Date;
  resultingLedgerId: string;
  createdBy: string;
}

export interface LedgerPatch {
  name?: string;
  /** `null` clears the lock. */
  lockedThrough?: string | null;
  status?: LedgerStatus;
  defaultRateSource?: string;
  rateMaxAgeDays?: number;
}

export interface NewAccount {
  id: string;
  kind: AccountKind;
  name: string;
  subtype: string;
  /** Currency code; required for ASSET and LIABILITY. */
  currency?: string;
  parentId?: string;
  /** Set for system accounts only; unique per ledger. */
  systemKey?: string;
  /** Local date `YYYY-MM-DD`. */
  openedAt: string;
}

export interface NewRate {
  id: string;
  base: string;
  quote: string;
  rate: Decimal;
  effectiveAt: Date;
  source: string;
  sourceType: ExchangeRate["sourceType"];
  supersedesId?: string;
}

export interface NewOperation {
  id: string;
  /** An `OperationType` or `REVERSAL`. */
  type: string;
  effectiveAt: Date;
  /** Date `YYYY-MM-DD` of `effectiveAt`. */
  effectiveDate: string;
  description: string;
  externalRef?: string;
  evidenceRef?: string;
  /** JSON-compatible; it is stored as JSON, so Dates and Decimals come back as text. */
  payload: unknown;
  ruleVersion: number;
  idempotencyKey: string;
  reversesOperationId?: string;
  supersedesOperationId?: string;
  originalRecordedAt?: Date;
  originalCreatedBy?: string;
}

export interface OperationRecord extends NewOperation {
  recordedAt: Date;
  createdBy: string;
}

/**
 * R11: what makes two operations look like the same thing entered twice. Reversal operations never match, and the
 * description is compared ignoring case and surrounding whitespace.
 */
export interface DuplicateQuery {
  accountId: string;
  /** Local date `YYYY-MM-DD`. */
  effectiveDate: string;
  /** Signed native amount of the posting on `accountId`. */
  amount: Decimal;
  description: string;
}

/** The ledger-wide entry; `ledgerId` is implied by the scope. Postings keep their array order (`position`). */
export type NewEntry = Omit<PostedEntry, "ledgerId">;

export interface NewConsumption {
  lotId: string;
  postingId: string;
  qty: Decimal;
  costFunctional: Decimal;
}

export interface StoredConsumption extends LotTake {
  postingId: string;
}

export interface AuditAppend {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  /** JSON-compatible snapshots; undefined is stored as null. */
  before?: unknown;
  after?: unknown;
}

export interface AuditRecord {
  seq: number;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  at: Date;
  before: unknown;
  after: unknown;
  prevHash: string;
  hash: string;
}

export interface NewAssertion {
  id: string;
  accountId: string;
  asOf: Date;
  nativeAmount: Decimal;
  evidenceRef?: string;
}

export interface Assertion {
  accountId: string;
  asOf: Date;
  nativeAmount: Decimal;
  evidenceRef?: string;
}

/** A label on movements. A deleted one is kept, so the history can still name it. */
export interface CategoryRecord {
  id: string;
  type: CategoryType;
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
  status: "ACTIVE" | "DELETED";
}

export interface LedgerTx {
  ledgers: {
    /** The scope's ledger, or null when it does not exist. */
    get(): Promise<LedgerRecord | null>;
    create(ledger: NewLedger): Promise<void>;
    /** Moves `lastSeq` by exactly one and returns the new value; an entry must be inserted with it (R16). */
    bumpSeq(): Promise<number>;
    update(patch: LedgerPatch): Promise<void>;
  };
  members: {
    get(userId: string): Promise<{ role: Role } | null>;
    add(userId: string, role: Role): Promise<void>;
    /** Ordered by user id. */
    list(): Promise<MemberInfo[]>;
    displayCurrency(userId: string): Promise<string | null>;
    /** `null` clears it. Throws for a code that is not a currency of the ledger. Only for the member's own row. */
    setDisplayCurrency(userId: string, code: string | null): Promise<void>;
  };
  currencies: {
    /** System catalog plus the ledger's own currencies. */
    all(): Promise<Currency[]>;
    idOf(code: string): Promise<string>;
  };
  accounts: {
    all(): Promise<Account[]>;
    /** Every account with its subtype, parent and system key, ordered by name then id. */
    info(): Promise<AccountInfo[]>;
    create(account: NewAccount): Promise<Account>;
    update(id: string, patch: { status?: "OPEN" | "CLOSED"; name?: string }): Promise<void>;
    /** `systemKey -> accountId`. */
    systemKeys(): Promise<ReadonlyMap<string, string>>;
  };
  rates: {
    /** Every rate of the pair, in either direction, effective at or before `at` (superseded ones included, R5). */
    candidates(base: string, quote: string, at: Date): Promise<ExchangeRate[]>;
    add(rate: NewRate): Promise<ExchangeRate>;
    /** Every rate of the ledger, superseded ones included, ordered by `effectiveAt` then id. */
    all(): Promise<ExchangeRate[]>;
  };
  operations: {
    byIdempotencyKey(key: string): Promise<OperationRecord | null>;
    get(id: string): Promise<OperationRecord | null>;
    insert(operation: NewOperation): Promise<void>;
    reversalOf(operationId: string): Promise<OperationRecord | null>;
    findDuplicates(query: DuplicateQuery): Promise<OperationRecord[]>;
    /** Every operation, reversals included, oldest `recordedAt` first. */
    all(): Promise<OperationRecord[]>;
  };
  entries: {
    /** The operation must exist and `entry.seq` must equal `lastSeq`. Postings are stored in array order. */
    insert(entry: NewEntry): Promise<void>;
    forOperation(operationId: string): Promise<PostedEntry | null>;
    /** In `seq` order. */
    all(): Promise<PostedEntry[]>;
  };
  lots: {
    all(): Promise<Lot[]>;
    /** `sourcePostingId` replaces the lot's `posting#i` reference; the posting must already be stored. */
    insert(lot: Lot, sourcePostingId: string): Promise<void>;
    /** Updates `qtyRemaining`, `costRemainingFunctional` and `voided` only; every other field is immutable. */
    apply(after: readonly Lot[]): Promise<void>;
    addConsumption(consumption: NewConsumption): Promise<void>;
    consumptionsFor(entryId: string): Promise<LotTake[]>;
    allConsumptions(): Promise<StoredConsumption[]>;
    /** Ids of the lots the entry created. */
    createdBy(entryId: string): Promise<string[]>;
    /**
     * Latest `effectiveAt` of an entry that created or consumed a lot of this account and currency. Voided lots do not
     * count. The draws of a reversed entry count at the date of the reversal, which is when the units came back.
     * `ignoreReversalOf` (an entry id) leaves that entry's draws out altogether: a correction posts its replacement
     * over the reversal it has just written, and that reversal must not make the replacement look out of order.
     */
    lastActivity(accountId: string, currency: string, opts?: { ignoreReversalOf?: string }): Promise<Date | null>;
  };
  audit: {
    /** Chains the new row to the current head; `at` is the store's clock. */
    append(append: AuditAppend): Promise<AuditRecord>;
    head(): Promise<AuditRecord | null>;
    all(): Promise<AuditRecord[]>;
  };
  assertions: {
    /** One assertion per (account, asOf): a second call replaces the amount and evidence. */
    upsert(assertion: NewAssertion): Promise<void>;
    all(): Promise<Assertion[]>;
  };
  imports: {
    /** `resultingLedgerId` must be the scope's ledger. */
    add(record: ImportRecord): Promise<void>;
    /** The imports the scope's ledger came from, oldest first. */
    list(): Promise<ImportRecord[]>;
    /** Imports of the file into any ledger the actor is a member of (not just the scope's), oldest first. */
    byFileHash(fileHash: string): Promise<ImportRecord[]>;
  };
  categories: {
    /** Every category, deleted ones included, oldest first. */
    all(): Promise<CategoryRecord[]>;
    get(id: string): Promise<CategoryRecord | null>;
    create(category: Omit<CategoryRecord, "status">): Promise<void>;
    update(id: string, patch: Partial<Pick<CategoryRecord, "name" | "icon" | "colour" | "status">>): Promise<void>;
    /** operationId -> categoryId. */
    labels(): Promise<ReadonlyMap<string, string>>;
    labelOf(operationId: string): Promise<string | null>;
    /** Sets or replaces the category of an operation. */
    label(operationId: string, categoryId: string): Promise<void>;
  };
}
