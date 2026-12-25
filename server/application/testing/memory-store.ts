import { nextAuditRecord, toJson } from "@/server/application/audit";
import { ForbiddenError, IdempotencyConflictError, NotAMemberError, StoreInvariantError } from "@/server/application/errors";
import type {
  Assertion,
  AuditRecord,
  CategoryRecord,
  Clock,
  ImportRecord,
  LedgerRecord,
  LedgerSummary,
  LedgerTx,
  NewConsumption,
  OperationRecord,
  Role,
  StoredConsumption,
  UnitOfWork,
} from "@/server/application/ports";
import { SYSTEM_CURRENCIES as CATALOG } from "@/server/application/system-currencies";
import { d, type Account, type Currency, type ExchangeRate, type Lot, type PostedEntry } from "@/server/domain";

/** The store returns currencies as the domain knows them: no display name. */
const SYSTEM_CURRENCIES: readonly Currency[] = CATALOG.map(({ code, kind, scale }) => ({ code, kind, scale }));

interface AccountRow extends Account {
  subtype: string;
  parentId?: string;
  systemKey?: string;
}

/**
 * Everything one ledger owns. Collections are never mutated in place: a write replaces the array, so a snapshot
 * is a shallow copy and a failed run is undone by simply not committing its working copy.
 */
export interface LedgerData {
  ledger: LedgerRecord;
  members: readonly { userId: string; role: Role; displayCurrency?: string }[];
  currencies: readonly Currency[];
  accounts: readonly AccountRow[];
  rates: readonly ExchangeRate[];
  operations: readonly OperationRecord[];
  entries: readonly PostedEntry[];
  lots: readonly Lot[];
  consumptions: readonly StoredConsumption[];
  audit: readonly AuditRecord[];
  assertions: readonly Assertion[];
  imports: readonly ImportRecord[];
  categories: readonly CategoryRecord[];
  labels: readonly { operationId: string; categoryId: string }[];
}

export interface MemoryState {
  ledgers: Map<string, LedgerData>;
}

const norm = (text: string): string => text.trim().toLowerCase();
const noop = (): void => {};
const byImportDate = (a: ImportRecord, b: ImportRecord): number => a.importedAt.getTime() - b.importedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new StoreInvariantError(message);
}

/**
 * An in-memory `UnitOfWork` with the semantics of the real one: a write run is atomic and serialized per ledger,
 * a read run sees a stable snapshot, and the database's own rules (seq, balance, uniqueness) are enforced.
 */
export function createMemoryStore(seed: Partial<MemoryState> = {}, opts: { clock?: Clock } = {}): { unitOfWork: UnitOfWork; state: MemoryState } {
  const state: MemoryState = { ledgers: seed.ledgers ?? new Map() };
  const clock: Clock = opts.clock ?? { now: () => new Date(), wallNow: () => new Date() };
  const tails = new Map<string, Promise<unknown>>();

  function exclusive<T>(key: string, job: () => Promise<T>): Promise<T> {
    const result = (tails.get(key) ?? Promise.resolve()).then(job);
    tails.set(key, result.then(noop, noop));
    return result;
  }

  const unitOfWork: UnitOfWork = {
    async listLedgers(actor) {
      const found: LedgerSummary[] = [];
      for (const { ledger, members } of state.ledgers.values()) {
        const member = members.find((m) => m.userId === actor.userId);
        if (!member) continue;
        found.push({
          id: ledger.id,
          name: ledger.name,
          functionalCurrency: ledger.functional.code,
          status: ledger.status,
          role: member.role,
          ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
        });
      }
      return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },
    async run(scope, fn, runOpts) {
      const { ledgerId, actor, mode } = scope;
      const execute = async (writable: boolean) => {
        const committed = state.ledgers.get(ledgerId);
        if (mode !== "create") {
          const member = committed?.members.find((m) => m.userId === actor.userId);
          if (!member) throw new NotAMemberError(actor.userId, ledgerId);
          if (mode === "write" && member.role === "VIEWER") throw new ForbiddenError("los lectores no pueden modificar el libro");
        }
        const holder: { data: LedgerData | undefined } = { data: committed };
        const idTaken = (table: "account" | "rate", id: string) =>
          [...state.ledgers.values()].some((l) => (table === "account" ? l.accounts : l.rates).some((row) => row.id === id));
        const memberImports = () =>
          [...state.ledgers.values()].filter((l) => l.ledger.id !== ledgerId && l.members.some((m) => m.userId === actor.userId)).flatMap((l) => l.imports);
        const result = await fn(createTx(holder, { ledgerId, actorId: actor.userId, writable, clock, idTaken, memberImports }));
        if (writable && holder.data && !runOpts?.dryRun) state.ledgers.set(ledgerId, holder.data);
        return result;
      };
      return mode === "read" ? execute(false) : exclusive(ledgerId, () => execute(true));
    },
  };
  return { unitOfWork, state };
}

function createTx(
  holder: { data: LedgerData | undefined },
  env: {
    ledgerId: string;
    actorId: string;
    writable: boolean;
    clock: Clock;
    idTaken: (table: "account" | "rate", id: string) => boolean;
    /** Imports into the actor's other ledgers. */
    memberImports: () => readonly ImportRecord[];
  },
): LedgerTx {
  const { ledgerId, actorId, writable, clock, idTaken, memberImports } = env;
  const data = (): LedgerData => {
    invariant(holder.data, `ledger ${ledgerId} does not exist`);
    return holder.data;
  };
  const edit = (patch: Partial<LedgerData>): void => {
    invariant(writable, "this unit of work is read-only");
    holder.data = { ...data(), ...patch };
  };
  const currencies = (): readonly Currency[] => [...SYSTEM_CURRENCIES, ...(holder.data?.currencies ?? [])];
  const hasCurrency = (code: string): boolean => currencies().some((c) => c.code === code);
  const toAccount = (row: AccountRow): Account => ({
    id: row.id,
    ledgerId: row.ledgerId,
    kind: row.kind,
    name: row.name,
    ...(row.currency !== undefined && { currency: row.currency }),
    status: row.status,
    openedAt: row.openedAt,
    isSystem: row.isSystem,
  });
  const entryById = (id: string): PostedEntry => {
    const found = data().entries.find((e) => e.id === id);
    invariant(found, `entry ${id} does not exist`);
    return found;
  };
  const postingIds = (entryId: string): ReadonlySet<string> => new Set(entryById(entryId).postings.map((p) => p.id));

  return {
    ledgers: {
      async get() {
        return holder.data ? { ...holder.data.ledger } : null;
      },
      async create(l) {
        invariant(writable, "this unit of work is read-only");
        invariant(!holder.data, `ledger ${l.id} already exists`);
        invariant(l.id === ledgerId, `the unit of work is scoped to ledger ${ledgerId}, not ${l.id}`);
        const functional = SYSTEM_CURRENCIES.find((c) => c.code === l.functionalCurrency);
        invariant(functional, `unknown functional currency ${l.functionalCurrency}`);
        holder.data = {
          ledger: {
            id: l.id,
            name: l.name,
            functional,
            status: "ACTIVE",
            lastSeq: 0,
            defaultRateSource: "MANUAL",
            rateMaxAgeDays: 7,
            ...(l.sourceExportCode !== undefined && { sourceExportCode: l.sourceExportCode }),
          },
          members: [],
          currencies: [],
          accounts: [],
          rates: [],
          operations: [],
          entries: [],
          lots: [],
          consumptions: [],
          audit: [],
          assertions: [],
          imports: [],
          categories: [],
          labels: [],
        };
      },
      async bumpSeq() {
        const { ledger } = data();
        edit({ ledger: { ...ledger, lastSeq: ledger.lastSeq + 1 } });
        return ledger.lastSeq + 1;
      },
      async update(patch) {
        const { ledger } = data();
        const { lockedThrough, ...rest } = patch;
        const next: LedgerRecord = { ...ledger, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) };
        if (lockedThrough === null) delete next.lockedThrough;
        else if (lockedThrough !== undefined) next.lockedThrough = lockedThrough;
        edit({ ledger: next });
      },
    },

    members: {
      async get(userId) {
        const member = holder.data?.members.find((m) => m.userId === userId);
        return member ? { role: member.role } : null;
      },
      async add(userId, role) {
        invariant(!data().members.some((m) => m.userId === userId), `${userId} is already a member`);
        edit({ members: [...data().members, { userId, role }] });
      },
      async list() {
        return [...data().members]
          .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0))
          .map(({ userId, role, displayCurrency }) => ({ userId, role, ...(displayCurrency !== undefined && { displayCurrency }) }));
      },
      async displayCurrency(userId) {
        return holder.data?.members.find((x) => x.userId === userId)?.displayCurrency ?? null;
      },
      async setDisplayCurrency(userId, code) {
        const { members } = data();
        invariant(members.some((x) => x.userId === userId), `${userId} is not a member`);
        invariant(code === null || hasCurrency(code), `unknown currency ${code}`);
        edit({
          members: members.map((x) => {
            if (x.userId !== userId) return x;
            const kept = { userId: x.userId, role: x.role };
            return code === null ? kept : { ...kept, displayCurrency: code };
          }),
        });
      },
    },

    currencies: {
      async all() {
        return [...currencies()];
      },
      async idOf(code) {
        invariant(hasCurrency(code), `unknown currency ${code}`);
        return `currency:${code}`;
      },
    },

    accounts: {
      async all() {
        return data().accounts.map(toAccount);
      },
      async info() {
        return [...data().accounts]
          .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
          .map((row) => ({
            ...toAccount(row),
            subtype: row.subtype,
            ...(row.parentId !== undefined && { parentId: row.parentId }),
            ...(row.systemKey !== undefined && { systemKey: row.systemKey }),
          }));
      },
      async create(a) {
        const { accounts } = data();
        invariant(a.kind !== "ASSET" && a.kind !== "LIABILITY" ? true : a.currency, `a ${a.kind} account needs a currency`);
        invariant(a.currency === undefined || hasCurrency(a.currency), `unknown currency ${a.currency}`);
        if (idTaken("account", a.id)) throw new IdempotencyConflictError(a.id);
        invariant(a.systemKey === undefined || !accounts.some((x) => x.systemKey === a.systemKey), `system key ${a.systemKey} is already taken`);
        invariant(a.parentId === undefined || accounts.some((x) => x.id === a.parentId), `parent ${a.parentId} does not exist`);
        const row: AccountRow = {
          id: a.id,
          ledgerId,
          kind: a.kind,
          name: a.name,
          subtype: a.subtype,
          ...(a.currency !== undefined && { currency: a.currency }),
          ...(a.parentId !== undefined && { parentId: a.parentId }),
          ...(a.systemKey !== undefined && { systemKey: a.systemKey }),
          status: "OPEN",
          openedAt: a.openedAt,
          isSystem: a.systemKey !== undefined,
        };
        edit({ accounts: [...accounts, row] });
        return toAccount(row);
      },
      async update(id, patch) {
        const { accounts } = data();
        invariant(accounts.some((x) => x.id === id), `account ${id} does not exist`);
        edit({
          accounts: accounts.map((x) =>
            x.id === id ? { ...x, ...(patch.status !== undefined && { status: patch.status }), ...(patch.name !== undefined && { name: patch.name }) } : x,
          ),
        });
      },
      async systemKeys() {
        return new Map(data().accounts.flatMap((a) => (a.systemKey === undefined ? [] : [[a.systemKey, a.id] as const])));
      },
    },

    rates: {
      async candidates(base, quote, at) {
        return data().rates.filter(
          (r) => ((r.base === base && r.quote === quote) || (r.base === quote && r.quote === base)) && r.effectiveAt.getTime() <= at.getTime(),
        );
      },
      async add(r) {
        const { rates } = data();
        invariant(hasCurrency(r.base) && hasCurrency(r.quote), `unknown currency in ${r.base}/${r.quote}`);
        invariant(r.supersedesId === undefined || rates.some((x) => x.id === r.supersedesId), `rate ${r.supersedesId} does not exist`);
        if (idTaken("rate", r.id)) throw new IdempotencyConflictError(r.id);
        const stored: ExchangeRate = { ...r, createdAt: clock.now() };
        edit({ rates: [...rates, stored] });
        return stored;
      },
      async all() {
        return [...data().rates].sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      },
    },

    operations: {
      async byIdempotencyKey(key) {
        return holder.data?.operations.find((o) => o.idempotencyKey === key) ?? null;
      },
      async get(id) {
        return holder.data?.operations.find((o) => o.id === id) ?? null;
      },
      async insert(o) {
        const { operations } = data();
        invariant(!operations.some((x) => x.id === o.id), `operation ${o.id} already exists`);
        invariant(!operations.some((x) => x.idempotencyKey === o.idempotencyKey), `idempotency key ${o.idempotencyKey} is already used`);
        invariant(o.externalRef === undefined || !operations.some((x) => x.externalRef === o.externalRef), `external reference ${o.externalRef} is already used`);
        invariant(o.reversesOperationId === undefined || operations.some((x) => x.id === o.reversesOperationId), `operation ${o.reversesOperationId} does not exist`);
        invariant(o.supersedesOperationId === undefined || operations.some((x) => x.id === o.supersedesOperationId), `operation ${o.supersedesOperationId} does not exist`);
        invariant(o.reversesOperationId === undefined || !operations.some((x) => x.reversesOperationId === o.reversesOperationId), `operation ${o.reversesOperationId} is already reversed`);
        edit({ operations: [...operations, { ...o, payload: toJson(o.payload), recordedAt: clock.now(), createdBy: actorId }] });
      },
      async all() {
        return [...data().operations].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
      },
      async reversalOf(operationId) {
        return holder.data?.operations.find((o) => o.reversesOperationId === operationId) ?? null;
      },
      async findDuplicates(q) {
        const { operations, entries } = data();
        return operations.filter((o) => {
          if (o.type === "REVERSAL" || o.effectiveDate !== q.effectiveDate || norm(o.description) !== norm(q.description)) return false;
          const entry = entries.find((e) => e.operationId === o.id);
          return entry?.postings.some((p) => p.accountId === q.accountId && p.amount.equals(q.amount)) ?? false;
        });
      },
    },

    entries: {
      async insert(e) {
        const { entries, operations, accounts, ledger } = data();
        invariant(operations.some((o) => o.id === e.operationId), `operation ${e.operationId} does not exist`);
        invariant(e.seq === ledger.lastSeq, `entry seq ${e.seq} must equal the ledger's lastSeq ${ledger.lastSeq}`);
        invariant(!entries.some((x) => x.id === e.id || x.seq === e.seq), `entry ${e.id} or seq ${e.seq} already exists`);
        invariant(e.postings.length >= 2, "an entry needs at least two postings");
        invariant(
          e.postings.reduce((sum, p) => sum.plus(p.functionalAmount), d("0")).isZero(),
          "the functional amounts of an entry must sum to zero",
        );
        invariant(e.postings.every((p) => accounts.some((a) => a.id === p.accountId)), "a posting references an unknown account");
        invariant((e.kind === "REVERSAL") === (e.reversesEntryId !== undefined), "a REVERSAL entry, and only it, names the entry it reverses");
        invariant(e.reversesEntryId === undefined || entries.some((x) => x.id === e.reversesEntryId), `entry ${e.reversesEntryId} does not exist`);
        invariant(e.reversesEntryId === undefined || !entries.some((x) => x.reversesEntryId === e.reversesEntryId), `entry ${e.reversesEntryId} is already reversed`);
        edit({ entries: [...entries, { ...e, ledgerId }] });
      },
      async forOperation(operationId) {
        return holder.data?.entries.find((e) => e.operationId === operationId) ?? null;
      },
      async all() {
        return [...data().entries].sort((a, b) => a.seq - b.seq);
      },
    },

    lots: {
      async all() {
        return [...data().lots];
      },
      async insert(lot, sourcePostingId) {
        const { lots, entries, accounts } = data();
        invariant(entries.some((e) => e.postings.some((p) => p.id === sourcePostingId)), `posting ${sourcePostingId} does not exist`);
        invariant(accounts.some((a) => a.id === lot.accountId), `account ${lot.accountId} does not exist`);
        invariant(!lots.some((l) => l.id === lot.id), `lot ${lot.id} already exists`);
        edit({ lots: [...lots, { ...lot, sourcePostingRef: sourcePostingId }] });
      },
      async apply(after) {
        const { lots } = data();
        const updates = new Map<string, Lot>();
        for (const next of after) {
          const current = lots.find((l) => l.id === next.id);
          invariant(current, `lot ${next.id} does not exist`);
          invariant(!next.qtyRemaining.isNegative() && next.qtyRemaining.lessThanOrEqualTo(current.qtyInitial), `lot ${next.id}: remaining quantity is out of range`);
          invariant(!next.costRemainingFunctional.isNegative(), `lot ${next.id}: remaining cost is negative`);
          updates.set(next.id, { ...current, qtyRemaining: next.qtyRemaining, costRemainingFunctional: next.costRemainingFunctional, voided: next.voided });
        }
        edit({ lots: lots.map((l) => updates.get(l.id) ?? l) });
      },
      async addConsumption(c: NewConsumption) {
        const { lots, entries, consumptions } = data();
        invariant(lots.some((l) => l.id === c.lotId), `lot ${c.lotId} does not exist`);
        invariant(entries.some((e) => e.postings.some((p) => p.id === c.postingId)), `posting ${c.postingId} does not exist`);
        invariant(c.qty.greaterThan(0), "a consumption takes a positive quantity");
        edit({ consumptions: [...consumptions, { lotId: c.lotId, postingId: c.postingId, qty: c.qty, costFunctional: c.costFunctional }] });
      },
      async consumptionsFor(entryId) {
        const ids = postingIds(entryId);
        return data()
          .consumptions.filter((c) => ids.has(c.postingId))
          .map(({ lotId, qty, costFunctional }) => ({ lotId, qty, costFunctional }));
      },
      async allConsumptions() {
        return [...data().consumptions];
      },
      async createdBy(entryId) {
        const ids = postingIds(entryId);
        return data()
          .lots.filter((l) => ids.has(l.sourcePostingRef))
          .map((l) => l.id);
      },
      async lastActivity(accountId, currency, opts) {
        const { lots, entries, consumptions } = data();
        // A voided lot and the draws of an entry that was reversed no longer affect FIFO, so they are not activity.
        // The reversal that gave those units back is: until its date they were gone.
        const effectiveAtOfPosting = new Map(entries.flatMap((e) => e.postings.map((p) => [p.id, e.effectiveAt] as const)));
        const entryOfPosting = new Map(entries.flatMap((e) => e.postings.map((p) => [p.id, e.id] as const)));
        const reversedAt = new Map(entries.filter((e) => e.kind === "REVERSAL").map((e) => [e.reversesEntryId, e.effectiveAt] as const));
        const mine = new Set(lots.filter((l) => l.accountId === accountId && l.currency === currency && !l.voided).map((l) => l.id));
        const times = [
          ...lots.filter((l) => mine.has(l.id)).map((l) => effectiveAtOfPosting.get(l.sourcePostingRef)),
          ...consumptions
            .filter((c) => mine.has(c.lotId) && entryOfPosting.get(c.postingId) !== opts?.ignoreReversalOf)
            .map((c) => reversedAt.get(entryOfPosting.get(c.postingId)) ?? effectiveAtOfPosting.get(c.postingId)),
        ].filter((t): t is Date => t !== undefined);
        return times.length === 0 ? null : new Date(Math.max(...times.map((t) => t.getTime())));
      },
    },

    audit: {
      async append(a) {
        const { audit } = data();
        const record = nextAuditRecord(ledgerId, audit.at(-1) ?? null, a, clock.now());
        edit({ audit: [...audit, record] });
        return record;
      },
      async head() {
        return holder.data?.audit.at(-1) ?? null;
      },
      async all() {
        return [...data().audit];
      },
    },

    assertions: {
      async upsert(a) {
        const { assertions, accounts } = data();
        invariant(accounts.some((x) => x.id === a.accountId), `account ${a.accountId} does not exist`);
        const stored: Assertion = { accountId: a.accountId, asOf: a.asOf, nativeAmount: a.nativeAmount, ...(a.evidenceRef !== undefined && { evidenceRef: a.evidenceRef }) };
        const same = (x: Assertion) => x.accountId === a.accountId && x.asOf.getTime() === a.asOf.getTime();
        edit({ assertions: assertions.some(same) ? assertions.map((x) => (same(x) ? stored : x)) : [...assertions, stored] });
      },
      async all() {
        return [...data().assertions];
      },
    },

    imports: {
      async add(record) {
        invariant(record.resultingLedgerId === ledgerId, `the unit of work is scoped to ledger ${ledgerId}, not ${record.resultingLedgerId}`);
        edit({ imports: [...data().imports, { ...record }] });
      },
      async list() {
        return [...(holder.data?.imports ?? [])].sort(byImportDate);
      },
      async byFileHash(fileHash) {
        return [...(holder.data?.imports ?? []), ...memberImports()].filter((r) => r.fileHash === fileHash).sort(byImportDate);
      },
    },

    categories: {
      async all() {
        return data().categories.map((c) => ({ ...c }));
      },
      async get(id) {
        const found = data().categories.find((c) => c.id === id);
        return found ? { ...found } : null;
      },
      async create({ id, type, name, icon, colour }) {
        const { categories } = data();
        invariant(!categories.some((c) => c.id === id), `category ${id} already exists`);
        edit({ categories: [...categories, { id, type, name, icon, colour, status: "ACTIVE" }] });
      },
      async update(id, patch) {
        const { categories } = data();
        invariant(categories.some((c) => c.id === id), `category ${id} does not exist`);
        const changes = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
        edit({ categories: categories.map((c) => (c.id === id ? { ...c, ...changes } : c)) });
      },
      async labels() {
        return new Map(data().labels.map((l) => [l.operationId, l.categoryId] as const));
      },
      async labelOf(operationId) {
        return data().labels.find((l) => l.operationId === operationId)?.categoryId ?? null;
      },
      async label(operationId, categoryId) {
        const { labels, operations, categories } = data();
        invariant(operations.some((o) => o.id === operationId), `operation ${operationId} does not exist`);
        invariant(categories.some((c) => c.id === categoryId), `category ${categoryId} does not exist`);
        const others = labels.filter((l) => l.operationId !== operationId);
        edit({ labels: [...others, { operationId, categoryId }] });
      },
    },
  };
}
