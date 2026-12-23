# OhMyGold Plan 3: Write Side — Use Cases and Repositories

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the ledger writable end to end: validated commands, use cases that post, reverse and correct operations through the existing domain, Prisma repositories behind ports, and the database guarantees the write side still lacks (seq, ordering, system accounts, empty entries).

**Architecture:** Hexagonal-lite. `server/application/` holds commands (Zod), ports, in-memory fake and use cases; it imports only the domain. `server/infrastructure/prisma/` implements the ports on the Prisma 8 client from `server/db/`. Every mutating use case runs inside one `UnitOfWork.run` (one DB transaction: GUCs, per-ledger lock, work, audit row). Use cases are tested against the in-memory fake (fast, runs in `npm test`); the same repository contract suite then runs against Prisma (`npm run test:db`).

**Tech Stack:** TypeScript, Vitest 4, Zod 4, decimal.js (domain only), Prisma 8 RC (`@prisma/orm-postgres` 8.0.0-rc.29), `pg`, embedded `@prisma/dev` for tests.

**Spec:** `docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md` (sections 6, 7, 10). Previous plans: `2026-12-22-ohmygold-domain-core.md`, `2026-12-22-ohmygold-per-account-lots-and-schema.md`.

## Plan series

1. Domain core (done). 2. Per-account lots + database foundation (done, PR #2).
3. **This plan**: write side (DB hardening round 2, application layer, Prisma repositories, use cases, integrity check use case).
4. Reports, net worth bridge (R10, R18, R19), tRPC and Clerk session wiring.
5. UI. 6. Excel import/export.

## Global Constraints

- Accounting correctness > data integrity > classification > features > aesthetics.
- Money is exact: `Decimal` in the domain, decimal **text** at the DB boundary. Persist with `toFixed()`, never `toString()` (it emits `1e-18`). No JS `number` for money anywhere.
- Debits positive, credits negative. Half-even rounding at currency scale.
- `server/domain/` stays pure. `server/application/` may import only `@/server/domain`, `zod` and `node:*`. Only `server/infrastructure/` may import `@prisma/*`, `pg` or `@/server/db`. Architecture tests enforce all three.
- Strict TDD: no production code without a failing test first. Conventional commits, no AI attribution lines. English for code, comments, SQL, docs.
- Run from `cd "C:/Users/Nico/Desktop/ohmygold"`. `npm test` (domain + application, must stay fast: the Husky hook runs it), `npm run test:db` (`*.db.test.ts`), `npx eslint server`, `npx tsc --noEmit`. `tsconfig` target is ES2017 (no BigInt literals).
- Never read `.env*`. Connection strings come from process env only (`TEST_DATABASE_URL`, `DATABASE_URL`).
- Read before touching Prisma: `.claude/skills/prisma-8/references/` (`queries.md`, `queries-postgres.md`, `runtime.md`, `migrations.md`) and `server/db/README.md` (migration workflow, SECURITY DEFINER convention, `migration ref set db` step). Read `node_modules/next/dist/docs/` before any Next code (none is planned here).
- Never reset or drop a database to fix a migration problem; author the migration that moves it forward.
- DB conventions from Plan 2 hold: `ON DELETE RESTRICT`, composite `(ledgerId, id)` FKs, validators that read other rows are `SECURITY DEFINER SET search_path = pg_catalog, public`, hardening `rawSql` rides a migration with a real contract change, patch scripts normalize CRLF.

## Decisions this plan makes (flag them in review)

1. **Clerk is not needed in Plan 3** (correcting an earlier statement). Use cases take `actor: { userId: string }`; membership comes from `ledger_member`. Clerk session wiring is Plan 4 with tRPC.
2. **Ports + fake + contract suite.** Use cases depend on `UnitOfWork`/`LedgerTx` ports. A shared `runStoreContract(factory)` suite runs against the in-memory fake (B3) and Prisma (C2, C3), so the fake cannot drift.
3. **Lock and sequencing (R16).** A write-mode unit of work first runs `SELECT ... FOR NO KEY UPDATE` on the ledger row (not `FOR UPDATE`: it would deadlock against child FK checks). Entry `seq` is allocated by `UPDATE ledger SET lastSeq = lastSeq + 1` **before** inserting the entry; the database enforces `entry.seq = ledger.lastSeq` and `lastSeq` moving by 0 or +1 only (A2). Audit `seq` is `MAX(audit.seq) + 1` under the same lock. Deadlock/serialization failures (40P01, 40001) are retried up to 3 times.
4. **Idempotency (R15) without a new column.** `operation.payload` stores the whole validated command (type, effectiveAt, description, params; not the key or actor). Replay compares `canonicalJson(stored)` with `canonicalJson(new)` under the lock: equal returns the original result (`replayed: true`, no writes), different throws `IdempotencyConflictError`. `CreateLedger` uses the client-generated `ledgerId` as its natural key.
5. **Posting order is persisted** (`posting.position`), because lot refs (`posting#i`) and reversal mirroring depend on array order (A1).
6. **System accounts get a `systemKey`** (`account.systemKey`, unique per ledger, `isSystem` iff `systemKey` is set). `CreateLedger` seeds them; FX Clearing accounts (`FX_CLEARING:<code>`) are created lazily on the first conversion (A1, D1, D2).
7. **System currency catalog** is seeded by a data migration (the app role cannot insert system currencies): ARS 2, USD 2, EUR 2, BRL 2 (FIAT) and USDC 6, USDT 6, BTC 8, ETH 18 (CRYPTO). Adjust the list in review (A3).
8. **Rate settings are ledger columns, not a table**: `ledger.defaultRateSource` (default `MANUAL`) and `ledger.rateMaxAgeDays` (default 7). `LedgerRateSetting` per pair stays in the spec for later (A1).
9. **Lot-chronology guard.** An operation that creates or consumes lots of (account, currency) is rejected (`OutOfOrderLotActivityError`) when its `effectiveAt` is earlier than that account+currency's latest lot activity. Chronological FIFO replay is not built; reversing the later operations is the way back. Cost: out-of-order data entry of FX history is refused (D2).
10. **One entry per operation.** `CorrectOperation` = a REVERSAL operation (+ entry) and a new operation (+ entry) with `supersedesOperationId`, in one transaction. Reversal operations have type `REVERSAL`.
11. **Ledger timezone is immutable once the ledger has an operation**, so R17 holds for history (A2).
12. **Per-currency native netting (M5) stays in the domain and the integrity check**, not in a deferred DB trigger (the Rounding posting interplay is domain knowledge).
13. **Isolation for the integrity check**: Prisma 8 documents no isolation option, so the unit of work issues `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` as raw SQL first (verified in C1).

## Review Focus

1. Replaying a command with the same idempotency key writes nothing new (no entry, lot change or audit row); a different payload conflicts; two concurrent identical commands produce one operation (D2, E2).
2. Concurrent postings in one ledger: unique, gap-free `seq`, a linear audit chain, no lot spent twice (E2, tier 2).
3. A failure at COMMIT (deferred balance trigger) or a trigger rejection leaves nothing behind: no operation, no audit row, `lastSeq` unchanged (C3, D2).
4. Posting order, `1e-18` and 38-digit decimals, `seq` and dates survive a round trip through the ORM path (C3).
5. Archived ledger, locked period, closed account, VIEWER role and a ledger the user is not a member of all fail with no writes; the client-supplied `ledgerId` is checked against membership, never trusted (D2, D5, D6).
6. Reversal after `lockedThrough` is dated today by default and lands in the open period; reversing an operation whose lots were spent is rejected (D3).
7. Out-of-order lot activity is rejected, not silently re-costed (D2).

## File structure

```
server/db/contract.prisma + migrations/        modify: write_side migration (A1, A2), seed migration (A3)
server/db/*.db.test.ts                         create: write-side-schema, write-side-guards, cross-ledger-fk
server/application/errors.ts                   create: ApplicationError family
server/application/commands.ts                 create: Zod schemas, OperationType, Command types
server/application/plan-operation.ts           create: command -> domain planner dispatcher
server/application/system-keys.ts              create: SYSTEM_KEYS, fxClearingKey, systemAccountsFor
server/application/ports.ts                    create: records, repositories, UnitOfWork, Clock, Ids
server/application/context.ts                  create: posting context builder, chronology guard, duplicates
server/application/use-cases/*.ts              create: one file per use case (+ *.test.ts)
server/application/testing/{memory-store,fixtures,store-contract}.ts   create
server/application/architecture.test.ts        create
server/infrastructure/prisma/{unit-of-work,mappers,errors}.ts          create
server/infrastructure/prisma/store/*.ts        create: repositories
server/domain/integrity/check.ts               modify: lot consumption check (E1)
```

---

# Part A: database write-side hardening

Read `server/db/README.md` and `server/db/contract.prisma` first. A1 and A2 share one migration (`write_side`): plan it once, add the `rawSql` of A2 in place, self-emit (`node <migration dir>/migration.ts`), advance the ref (`prisma migration ref set db <dir>`). Plan **without** `--backfill`: the tables are empty and the planner's temporary defaults are acceptable only for that reason (same as `lot_availability`).

### Task A1: Contract additions (position, systemKey, rate settings, reversal shape)

**Files:** Modify `server/db/contract.prisma`; regenerate `contract.json|contract.d.ts`; new migration dir; Create `server/db/write-side-schema.db.test.ts`; Modify `server/db/migrations.db.test.ts` (expected objects), `server/db/testing/world.ts` (insert `position`), `server/db/README.md` (hardening matrix rows).

**Interfaces:**
- Produces columns: `posting.position smallint NOT NULL` with `UNIQUE(entryId, position)` and `CHECK position >= 0`; `account.systemKey text NULL` with partial unique `(ledgerId, systemKey) WHERE systemKey IS NOT NULL` and `CHECK ("isSystem" = ("systemKey" IS NOT NULL))`; `ledger.defaultRateSource text NOT NULL DEFAULT 'MANUAL'`, `ledger.rateMaxAgeDays int NOT NULL DEFAULT 7 CHECK > 0`; partial unique on `journal_entry("reversesEntryId") WHERE NOT NULL`; `CHECK ((kind = 'REVERSAL') = ("reversesEntryId" IS NOT NULL))` on `journal_entry`; `CHECK ("reversesOperationId" IS DISTINCT FROM id AND "supersedesOperationId" IS DISTINCT FROM id)` on `operation`; `CHECK amount <> 0` on `posting`; `GRANT UPDATE ("defaultRateSource", "rateMaxAgeDays")` on `ledger` to `ohmygold_app`.

- [ ] **Step 1: Write failing tests** in `write-side-schema.db.test.ts`: duplicate `(entryId, position)` -> 23505; negative position -> 23514; `systemKey` set with `isSystem=false` -> 23514 and the reverse -> 23514; duplicate `(ledgerId, systemKey)` -> 23505 but the same key in two ledgers is fine; two entries reversing the same entry -> 23505; `REVERSAL` without `reversesEntryId` -> 23514 and `POSTING` with one -> 23514; operation reversing itself -> 23514; zero-amount posting -> 23514; as `ohmygold_app` the ledger's `defaultRateSource` is updatable and `name`-only columns before are unchanged.
- [ ] **Step 2: Run** `npm run test:db -- server/db/write-side-schema.db.test.ts`. Expected: FAIL (columns missing).
- [ ] **Step 3: Edit the contract, plan the migration, advance the ref, update `world.ts`** (every posting insert supplies `position`, `insertPostedEntry` uses 0 and 1). Re-emit (`npm run db:emit`).
- [ ] **Step 4: Run** the new test plus the whole `npm run test:db`. Expected: PASS, `prisma db verify --strict` still passes (migrations test).
- [ ] **Step 5: Commit** `feat(db): persist posting order, system keys and rate settings`.

### Task A2: Write-side triggers (seq, empty entries, cycles, timezone, currency scope)

**Files:** Modify the `write_side` migration's `rawSql` (same dir as A1); Create `server/db/write-side-guards.db.test.ts`; Modify `server/db/migrations.db.test.ts` (`EXPECTED_TRIGGERS`), `server/db/README.md`.

**Interfaces (all `SECURITY DEFINER SET search_path = pg_catalog, public`, SQLSTATE 23514 unless noted):**
- `ledger_validate_entry_seq()` BEFORE INSERT on `journal_entry`: `NEW.seq` must equal `ledger."lastSeq"`.
- `ledger_guard_ledger()` (replace): additionally `NEW."lastSeq" IN (OLD."lastSeq", OLD."lastSeq" + 1)`; `timezone` may not change when an `operation` exists for the ledger.
- `ledger_check_entry_not_empty()` constraint trigger on `journal_entry`, AFTER INSERT, DEFERRABLE INITIALLY DEFERRED: the entry has >= 2 postings at COMMIT.
- `ledger_guard_account_parent()` BEFORE INSERT OR UPDATE OF `parentId` on `account`: no cycle (walk ancestors with a recursive CTE).
- `ledger_guard_currency_code()` BEFORE INSERT on `currency`: a ledger currency may not reuse a system currency code (23505).

- [ ] **Step 1: Write failing tests**: inserting an entry with `seq` != `lastSeq` fails (after bumping `lastSeq` by 1 it succeeds, and a second entry with the same `seq` fails 23505 on the unique); `lastSeq` +2 and a decrease fail; an entry with zero or one posting fails at COMMIT; entry with two balanced postings passes; account A -> B -> A parent cycle and self-parent fail; changing `timezone` fails once an operation exists and succeeds before; a ledger currency with code `USD` fails when a system `USD` exists; the six cross-ledger reference columns missing from Plan 2 (M8: `lot.sourcePostingId`, `lot_consumption.postingId`, `journal_entry.operationId`, `journal_entry.reversesEntryId`, `exchange_rate.supersedesId`, `operation.supersedesOperationId`) reject a row from another ledger.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Add the functions and triggers to the migration `rawSql`**, re-self-emit, `npm run test:db` migrates fresh.
- [ ] **Step 4: Run** `npm run test:db`. Expected: all green. If an M8 case reveals a missing composite FK, fix it in the contract (A1's migration) and say so in the commit.
- [ ] **Step 5: Commit** `feat(db): enforce seq allocation, entry shape and ledger-scoped codes`.

### Task A3: Seed the system currency catalog

**Files:** Create a data migration under `server/db/migrations/app/` via `prisma migration new --name seed_system_currencies` (read `migrations.md` § data migration: inserts go in `dataTransform`, never `rawSql`); Create `server/db/seed-currencies.db.test.ts`.

**Interfaces:** Produces system `currency` rows (`ledgerId` NULL) for ARS, USD, EUR, BRL (FIAT, scale 2) and USDC, USDT (CRYPTO, 6), BTC (CRYPTO, 8), ETH (CRYPTO, 18).

- [ ] **Step 1: Write failing test**: after `migratedDatabase()` boots, `SELECT code, kind, scale FROM currency WHERE "ledgerId" IS NULL ORDER BY code` equals the list above; as `ohmygold_app` the rows are readable under any `app.ledger_id`, and inserting a system currency fails 42501/RLS.
- [ ] **Step 2: Run.** Expected: FAIL (no rows).
- [ ] **Step 3: Author the migration, advance the ref, re-emit if the contract hash moved.**
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS (migrations chain test still one chain).
- [ ] **Step 5: Commit** `feat(db): seed the system currency catalog`.

---

# Part B: application foundation (no Prisma)

### Task B1: Layering, errors and architecture test

**Files:** Create `server/application/errors.ts`, `server/application/architecture.test.ts`; Modify `server/domain/architecture.test.ts` (also forbid importing `@/server/application` and `@/server/infrastructure`).

**Interfaces:**
```ts
export class ApplicationError extends Error { constructor(readonly code: string, message: string) }
// subclasses, code in quotes: ValidationError "VALIDATION" (issues: readonly string[]),
// NotAMemberError "NOT_A_MEMBER", ForbiddenError "FORBIDDEN", LedgerNotFoundError "LEDGER_NOT_FOUND",
// OperationNotFoundError "OPERATION_NOT_FOUND", IdempotencyConflictError "IDEMPOTENCY_CONFLICT",
// OutOfOrderLotActivityError "LOT_ACTIVITY_OUT_OF_ORDER", ConcurrencyError "CONCURRENCY",
// StoreInvariantError "STORE_INVARIANT"
```

- [ ] **Step 1: Write the failing architecture test**: every `.ts` under `server/application` imports no `@prisma/*`, `pg`, `next`, `react`, `@trpc`, `@clerk`, `@/server/db`, `@/server/infrastructure`; (a seeded temp file with a forbidden import is flagged, mirroring the domain test).
- [ ] **Step 2: Run** `npx vitest run server/application server/domain/architecture.test.ts`. Expected: FAIL (errors missing / test cannot find the folder).
- [ ] **Step 3: Implement** `errors.ts` and the test helper.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add layering rules and the application error family`.

### Task B2: Commands (Zod) and the planner dispatcher

**Files:** Create `server/application/commands.ts`, `server/application/plan-operation.ts`, `server/application/system-keys.ts` and their `*.test.ts`.

**Interfaces:**
```ts
export const OPERATION_TYPES = ["OPENING_BALANCE","INCOME","EXPENSE","TRANSFER","CONVERSION","ADJUSTMENT"] as const;
export type OperationType = (typeof OPERATION_TYPES)[number] | "REVERSAL";
// Money inputs are { currency: string; amount: string } (decimal text, no exponent); dates are ISO instants (Z).
export interface CommandMeta { idempotencyKey: string; effectiveAt: Date; description: string; externalRef?: string; evidenceRef?: string }
export type PostCommand = CommandMeta & ({ type: "OPENING_BALANCE"; accountId; amount: MoneyInput; cost?: { kind: "EXPLICIT"; functional: MoneyInput } | { kind: "ASSUMED_AT_MARKET" } }
  | { type: "INCOME"; assetAccountId; incomeLines: AccountAmount[]; deductionLines?: AccountAmount[] }
  | { type: "EXPENSE"; assetAccountId; lines: AccountAmount[] }
  | { type: "TRANSFER"; fromAccountId; toAccountId; amount: MoneyInput; fee?: { amount: MoneyInput; expenseAccountId } }
  | { type: "CONVERSION"; fromAccountId; toAccountId; from: MoneyInput; to: MoneyInput; executedFunctional?: MoneyInput; fee?: {...} }
  | { type: "ADJUSTMENT"; accountId; direction: "INCREASE"|"DECREASE"; amount: MoneyInput; reason: string });
// every PostCommand may carry rateOverrides?: { base: string; quote: string; rate: string; reason: string }[]
export function parsePostCommand(input: unknown): PostCommand;           // throws ValidationError
export function commandPayload(c: PostCommand): unknown;                 // everything except idempotencyKey; this is what operation.payload stores
export function planOperation(ctx: PostingContext, c: PostCommand, currencies: ReadonlyMap<string, Currency>): PlannedEntry;
// system-keys.ts
export const SYSTEM_KEYS = { openingBalances, realizedFxGain, realizedFxLoss, rounding, unreconciledDifference, fees, interestIncome, taxes } as const;
export const fxClearingKey = (code: string) => `FX_CLEARING:${code}`;
export function systemAccountsFor(accounts: ReadonlyMap<string, Account>, byKey: ReadonlyMap<string, string>): SystemAccounts;  // throws StoreInvariantError if a key is missing
```
Account kinds for seeded accounts must be the kinds `server/domain/testing/fixtures.ts` `makeAccounts()` uses for the same roles, so the planners accept them.

- [ ] **Step 1: Write failing tests**: `parsePostCommand` rejects amounts as JS numbers, `"1e3"`, negative amounts, unknown type, a missing `idempotencyKey`, a non-UTC `effectiveAt`; accepts each of the six types; `commandPayload` omits the key and is stable under key reordering (`canonicalJson` equal); `planOperation` returns the same `PlannedEntry` as calling `planIncome`/`planConversion`/... directly for each type (use `makeContext`); a `rateOverrides` entry is used by `resolveRate` and recorded with origin `USER_OVERRIDE`, a blank reason is rejected.
- [ ] **Step 2: Run** `npx vitest run server/application`. Expected: FAIL.
- [ ] **Step 3: Implement** schemas, parser, `planOperation` (switch on `type`, `Money.of` per currency scale), `systemAccountsFor`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add validated operation commands and the planner dispatcher`.

### Task B3: Ports, in-memory fake and the store contract suite

**Files:** Create `server/application/ports.ts`, `server/application/testing/memory-store.ts`, `server/application/testing/fixtures.ts`, `server/application/testing/store-contract.ts`, `server/application/testing/memory-store.test.ts`.

**Interfaces:**
```ts
export interface Actor { userId: string }
export interface Clock { now(): Date }                    // ms precision
export interface Ids { newId(): string }
export interface LedgerScope { ledgerId: string; actor: Actor; mode: "read" | "write" }   // write: locks the ledger row first
export interface UnitOfWork { run<T>(scope: LedgerScope, fn: (tx: LedgerTx) => Promise<T>, opts?: { isolation?: "REPEATABLE_READ_READ_ONLY" }): Promise<T> }
export interface LedgerRecord { id; name; functional: Currency; timezone; lockedThrough?: string; status: "ACTIVE"|"ARCHIVED"; lastSeq: number; defaultRateSource: string; rateMaxAgeDays: number }
export interface LedgerTx {
  ledgers: { get(): Promise<LedgerRecord | null>; create(l: NewLedger): Promise<void>; bumpSeq(): Promise<number>; update(patch: LedgerPatch): Promise<void> };
  members: { get(userId: string): Promise<{ role: "OWNER"|"EDITOR"|"VIEWER" } | null>; add(userId: string, role: string): Promise<void> };
  currencies: { all(): Promise<Currency[]>; idOf(code: string): Promise<string> };
  accounts: { all(): Promise<Account[]>; create(a: NewAccount): Promise<Account>; update(id: string, patch: { status?: "OPEN"|"CLOSED"; name?: string }): Promise<void>; systemKeys(): Promise<ReadonlyMap<string, string>> };
  rates: { candidates(base: string, quote: string, at: Date): Promise<ExchangeRate[]>; add(r: NewRate): Promise<ExchangeRate> };
  operations: { byIdempotencyKey(k: string): Promise<OperationRecord | null>; get(id: string): Promise<OperationRecord | null>; insert(o: NewOperation): Promise<void>; reversalOf(operationId: string): Promise<OperationRecord | null>; findDuplicates(q: DuplicateQuery): Promise<OperationRecord[]> };
  entries: { insert(e: NewEntry): Promise<void>;       // entry + postings (with position) in one call
             forOperation(operationId: string): Promise<PostedEntry | null>; all(): Promise<PostedEntry[]> };
  lots: { all(): Promise<Lot[]>; insert(l: Lot, sourcePostingId: string): Promise<void>; apply(after: readonly Lot[]): Promise<void>;   // updates only qtyRemaining/costRemaining/voided
          addConsumption(c: { lotId; postingId; qty: Decimal; costFunctional: Decimal }): Promise<void>;
          consumptionsFor(entryId: string): Promise<LotTake[]>; createdBy(entryId: string): Promise<string[]>;
          lastActivity(accountId: string, currency: string): Promise<Date | null> };
  audit: { append(a: AuditAppend): Promise<AuditRow>;  head(): Promise<AuditRow | null>; all(): Promise<AuditRow[]> };
  assertions: { upsert(a: NewAssertion): Promise<void>; all(): Promise<Assertion[]> };
}
export function createMemoryStore(seed?: Partial<MemoryState>): { unitOfWork: UnitOfWork; state: MemoryState };
export function runStoreContract(name: string, factory: () => Promise<{ unitOfWork: UnitOfWork; seedLedger(): Promise<{ ledgerId: string; actor: Actor }>; close(): Promise<void> }>): void;
```
`UnitOfWork.run` in the fake snapshots state and restores it when `fn` throws (atomicity); in write mode it throws `NotAMemberError` when `actor` is not a member and takes a per-ledger mutex (promise queue) so concurrent runs serialize. `audit.append` computes `seq`, `prevHash`, `hash` with `chainHash` over the payload `{ ledgerId, seq, actorId, action, entityType, entityId, at, before, after }` (`at` = ms ISO).

- [ ] **Step 1: Write failing tests** (`memory-store.test.ts` calls `runStoreContract` with the fake): `bumpSeq` returns 1, 2, 3 and never repeats under two concurrent `run`s; an entry inserted with postings reads back with postings in `position` order; a thrown error rolls back every repository (entries, lots, audit, `lastSeq`); `lots.apply` cannot change `qtyInitial`/`acquiredAt`; `audit.append` chain verifies with `verifyChain` and `head()` returns the latest; a non-member `run` throws `NotAMemberError`, a `VIEWER` in write mode throws `ForbiddenError`; `rates.candidates` never returns a rate after `at`.
- [ ] **Step 2: Run** `npx vitest run server/application/testing`. Expected: FAIL.
- [ ] **Step 3: Implement** the ports, the fake and the contract suite (fixtures: a seeded ledger with ARS functional, owner `u1`, system accounts from `SYSTEM_KEYS`, plus the `makeAccounts()` roles).
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add ports, the in-memory store and the store contract suite`.

### Task B4: Posting context assembly, chronology guard, duplicates

**Files:** Create `server/application/context.ts`, `server/application/context.test.ts`.

**Interfaces:**
```ts
export async function loadPostingContext(tx: LedgerTx, input: { ledger: LedgerRecord; effectiveAt: Date; overrides: RateOverride[]; ids: Ids }): Promise<{ ctx: PostingContext; accounts: ReadonlyMap<string, Account> }>;
export async function ensureFxClearing(tx: LedgerTx, codes: readonly string[], ids: Ids): Promise<void>;   // creates FX_CLEARING:<code> (isSystem, systemKey) when missing
export function assertLotChronology(planned: PlannedEntry, ctx: PostingContext, activity: ReadonlyMap<string, Date>): void;  // key `${accountId}|${currency}`; throws OutOfOrderLotActivityError
export function duplicateWarnings(found: readonly OperationRecord[]): DuplicateWarning[];
```
`resolveRate` loads candidates up front for every pair the command can need (each currency in the command vs the functional one) and closes over `lookupRate` with `source = ledger.defaultRateSource`, `maxAgeMs = ledger.rateMaxAgeDays * 86_400_000`; overrides win and are `overrideRate` snapshots.

- [ ] **Step 1: Write failing tests**: missing rate -> `RateNotFoundError` (domain), stale -> `StaleRateError`, future rate ignored; FX clearing accounts are created once and reused; `assertLotChronology` throws when `effectiveAt` is before the account+currency's last lot activity, passes when equal or later, and ignores accounts the entry does not touch; `duplicateWarnings` maps matches to `{ operationId, reason }`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** against the fake.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): assemble posting context and guard lot chronology`.

---

# Part C: Prisma infrastructure

### Task C1: Spike, unit of work, mappers

**Files:** Create `server/infrastructure/prisma/{unit-of-work,mappers,errors}.ts`, `server/infrastructure/prisma/spike.db.test.ts` (kept as a regression test), `server/infrastructure/prisma/mappers.test.ts`; Modify `server/db/testing/database.ts` (helper `createTestDb()` returning a `Db`).

**Interfaces:**
```ts
export function createUnitOfWork(db: Db, opts?: { assumeRole?: string; clock?: Clock }): UnitOfWork;
// run(): db.transaction -> [SET TRANSACTION ISOLATION ... if asked] -> set_config('app.user_id', actor, true) and ('app.ledger_id', ledgerId, true)
//        -> assumeRole ? SET LOCAL ROLE : nothing (tests only) -> write mode: SELECT ... FOR NO KEY UPDATE on the ledger row
//        retries 40P01/40001 up to 3 times, then throws ConcurrencyError; other SqlQueryError -> StoreConstraintError { sqlState, constraint, table }.
export const toDbDecimal = (d: Decimal): string => d.toFixed();
export const fromDbDecimal = (s: string): Decimal => d(s);
export const toSeq = (b: bigint): number;      // throws StoreInvariantError when > Number.MAX_SAFE_INTEGER
```

- [ ] **Step 1: Write failing spike tests (`*.db.test.ts`)** that settle the unproven items from the Plan 2 digest, each as its own test: an ORM insert into `journal_entry` omitting `createdTxid` works and reads back; ids can be supplied by the app (`randomUUID()`) to the ORM; `NumericString` round trip of `0.000000000000000001` and `12345678901234567890.123456789012345678` through the ORM; a unique violation (`idempotencyKey`) surfaces as `SqlQueryError` with `sqlState 23505` and `constraint` through the ORM path; a deferred-balance failure surfaces from `db.transaction` itself at COMMIT with `23514`; `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` as the first statement works; `FOR NO KEY UPDATE` via `tx.orm...forNoKeyUpdate()` or raw SQL locks (two overlapping transactions serialize: tier 2 only, skipped without `TEST_DATABASE_URL`); `assumeRole: "ohmygold_app"` makes RLS apply on the embedded server (a read without `app.ledger_id` sees nothing).
- [ ] **Step 2: Run** `npm run test:db -- server/infrastructure`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `createUnitOfWork`, mappers, error mapping. **Decision gate:** if the ORM path cannot insert `journal_entry` or surface `sqlState`, implement the affected repositories with `tx.raw.sql` (parameterized) and note it in the commit; the ports do not change.
- [ ] **Step 4: Run** the spike file, `npm test`, `npx tsc --noEmit`. Expected: PASS (tier 2 tests skipped when no external DB).
- [ ] **Step 5: Commit** `feat(infrastructure): add the Prisma unit of work and mappers`.

### Task C2: Prisma store, part 1 (ledger, members, currencies, accounts, rates)

**Files:** Create `server/infrastructure/prisma/store/{ledgers,members,currencies,accounts,rates}.ts`, `store/index.ts` (`createLedgerTx(tx, ids, clock): LedgerTx` composing all repositories, part 2 stubbed with `not implemented`), `store/store.db.test.ts`.

**Interfaces:** implements `LedgerTx.ledgers|members|currencies|accounts|rates` from B3. `currencies.idOf` and `accounts.*` map currency code <-> id and `Account.currency` to the **code**; `accounts.systemKeys()` returns `systemKey -> accountId`.

- [ ] **Step 1: Write the failing test**: `store.db.test.ts` runs `runStoreContract` for part 1 (the suite is split by repository group so each part can run alone) with the Prisma store, using `createUnitOfWork(db, { assumeRole: "ohmygold_app" })`; plus: a user who is not a member sees no ledger, a currency id of another ledger is rejected, system currencies cannot be inserted by the app, `bumpSeq` moves `lastSeq` by exactly 1 (and returns `number`).
- [ ] **Step 2: Run** `npm run test:db -- server/infrastructure/prisma/store`. Expected: FAIL.
- [ ] **Step 3: Implement** the repositories (every write supplies `createdBy = actor.userId`).
- [ ] **Step 4: Run** the file and `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(infrastructure): add Prisma repositories for ledgers, accounts and rates`.

### Task C3: Prisma store, part 2 (operations, entries, lots, audit, assertions)

**Files:** Create `store/{operations,entries,lots,audit,assertions}.ts`; extend `store/store.db.test.ts`.

**Interfaces:** implements the rest of `LedgerTx`. `entries.insert` writes in this order inside the caller's transaction: operation (done by `operations.insert`), `journal_entry` (with `seq` = the value returned by `ledgers.bumpSeq`), postings (`position` = array index), and returns posting ids so `lots.insert(l, sourcePostingId)` and `lots.addConsumption` can reference them (`NewEntry` carries a `postingRefs: ReadonlyMap<string, string>` filled by the repository, i.e. `posting#i` -> uuid). `audit.append` reads `head()` and computes the next row; `at` comes from the injected clock.

- [ ] **Step 1: Write failing tests** (contract parts 2 plus Prisma-only): postings read back in `position` order including 12 postings; decimals `1e-18` and a 38-digit value round trip as the same text; two entries in one transaction get consecutive `seq`; an unbalanced entry makes `db.transaction` fail at COMMIT and **nothing** remains (no operation, no entry, no audit row, `lastSeq` unchanged); an entry with one posting fails at COMMIT; `lots.apply` updates only the three mutable columns; `lastActivity` returns the latest `effectiveAt` among creating postings and consumptions of the account+currency; an audit chain of 3 rows passes `verifyChain` after a reload.
- [ ] **Step 2: Run** `npm run test:db -- server/infrastructure/prisma/store`. Expected: FAIL.
- [ ] **Step 3: Implement** the repositories.
- [ ] **Step 4: Run** `npm run test:db` and `npm test`. Expected: PASS; the same contract suite is green on the fake and on Prisma.
- [ ] **Step 5: Commit** `feat(infrastructure): add Prisma repositories for the journal, lots and audit`.

---

# Part D: use cases (each tested on the fake first)

Common shape: `export async function xxx(deps: { uow: UnitOfWork; clock: Clock; ids: Ids }, input: XxxInput): Promise<XxxResult>`. Every mutating use case runs `uow.run({ mode: "write", ... })`, checks the role (OWNER/EDITOR may write, VIEWER may not), and ends with exactly one `audit.append` (R14).

### Task D1: CreateLedger

**Files:** Create `server/application/use-cases/create-ledger.ts` + test.

**Interfaces:** `createLedger(deps, input: { ledgerId: string; name: string; functionalCurrency: string; timezone: string; actor: Actor }): Promise<{ ledgerId: string; created: boolean }>`. Seeds: the owner `ledger_member`, all `SYSTEM_KEYS` accounts (kinds as in B2), audit action `LEDGER_CREATED`. Idempotent on `ledgerId`: same params returns `created: false`; different params throws `IdempotencyConflictError`.

- [ ] **Step 1: Write failing tests**: creates the ledger, owner membership, all system accounts (`isSystem`, `systemKey`); functional currency must be a catalog currency, else `ValidationError`; invalid timezone rejected; replay returns `created: false` with no second audit row; different params conflict; the creating user is OWNER.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add CreateLedger`.

### Task D2: PostOperation

**Files:** Create `server/application/use-cases/post-operation.ts` + test.

**Interfaces:**
```ts
postOperation(deps, input: { ledgerId: string; actor: Actor; command: unknown }):
  Promise<{ operationId: string; entryId: string; seq: number; replayed: boolean; warnings: DuplicateWarning[] }>;
```
Flow inside one write unit of work: `parsePostCommand` -> idempotency lookup (replay or conflict) -> `ledger` guards via `assertPostable` for **every** account the plan touches (system accounts included) -> `ensureFxClearing` -> `loadPostingContext` -> `planOperation` -> `assertLotChronology` -> `ledgers.bumpSeq` -> insert operation (`effectiveDate` from `assertPostable`, `ruleVersion = RULE_VERSION`, payload = `commandPayload`) -> entry + postings -> lots (insert created, `apply` after-state, consumptions with resolved posting ids) -> `findDuplicates` (warning only) -> one audit row `OPERATION_POSTED`.

- [ ] **Step 1: Write failing tests** (fake store, domain fixtures): each of the six types posts and the entry sums to zero; income in USDC creates a lot, expense from it consumes FIFO and reduces `qtyRemaining`; conversion creates FX clearing accounts once; replay with the same key and same payload returns the original ids with `replayed: true` and adds no entry, no lot change, no audit row; same key with a different amount throws `IdempotencyConflictError`; locked period, archived ledger, closed account, before `openedAt` each throw their domain error with **no writes**; VIEWER -> `ForbiddenError`; non-member -> `NotAMemberError`; a stale or missing rate rejects the whole operation; `effectiveAt` earlier than the account's last lot activity -> `OutOfOrderLotActivityError`; same account/date/amount/description yields a warning but still posts; `seq` increments by one per operation; audit chain verifies.
- [ ] **Step 2: Run** `npx vitest run server/application/use-cases/post-operation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add PostOperation`.

### Task D3: ReverseOperation

**Files:** Create `server/application/use-cases/reverse-operation.ts` + test.

**Interfaces:**
```ts
reverseOperation(deps, input: { ledgerId; actor; operationId: string; idempotencyKey: string; reason: string; effectiveAt?: Date }):
  Promise<{ reversalOperationId: string; entryId: string; seq: number; replayed: boolean }>;
```
Loads the original entry, `reversalOf`, consumptions and created lots, calls `planReversal`, inserts a `REVERSAL` operation (`reversesOperationId`) with a `REVERSAL` entry (`reversesEntryId`), restores/voids lots, audit `OPERATION_REVERSED`.

- [ ] **Step 1: Write failing tests**: mirror nets the accounts to zero and restores consumed lots exactly; the mirror copies the original rate snapshots; default date is today in the ledger timezone, and after `lockedThrough` it lands in the open period; backdating into a locked period -> `PeriodLockedError`; reversing twice -> `AlreadyReversedError`; reversing a reversal -> `CannotReverseReversalError`; reversing an income whose lot was partly spent -> `LotInUseError` with no writes; replay by key returns the same result; unknown operation -> `OperationNotFoundError`.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add ReverseOperation`.

### Task D4: CorrectOperation

**Files:** Create `server/application/use-cases/correct-operation.ts` + test.

**Interfaces:**
```ts
correctOperation(deps, input: { ledgerId; actor; operationId: string; reason: string; replacement: unknown /* PostCommand */; reverseAt?: Date }):
  Promise<{ reversalOperationId: string; operationId: string; replayed: boolean }>;
```
Reverse (D3 logic, shared internal function, not a nested unit of work) then post the replacement with `supersedesOperationId`, all in one transaction and one audit row `OPERATION_CORRECTED` (before = original payload, after = replacement payload). The replacement's idempotency key makes the whole call replay-safe.

- [ ] **Step 1: Write failing tests**: both operations exist, original is reversed, the replacement has `supersedesOperationId`; if the replacement is invalid or rejected (e.g. stale rate) the reversal is **not** persisted (atomic); replay is a no-op; correcting after `lockedThrough` puts both in the first open period.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add CorrectOperation`.

### Task D5: Accounts and rates

**Files:** Create `server/application/use-cases/{create-account,close-account,reopen-account,add-exchange-rate}.ts` + tests.

**Interfaces:**
```ts
createAccount(deps, input: { ledgerId; actor; kind: AccountKind; name: string; currency?: string; subtype: string; parentId?: string; openedAt: string }): Promise<{ accountId: string }>;
closeAccount(deps, input: { ledgerId; actor; accountId: string }): Promise<void>;     // zero native + zero functional balance, no open lots
reopenAccount(deps, input: { ledgerId; actor; accountId: string }): Promise<void>;
addExchangeRate(deps, input: { ledgerId; actor; base: string; quote: string; rate: string; effectiveAt: Date; source: string; sourceType: "MANUAL"|"IMPORTED"|"API"; supersedesId?: string }): Promise<{ rateId: string }>;
```
Audit actions `ACCOUNT_CREATED|CLOSED|REOPENED`, `RATE_ADDED`.

- [ ] **Step 1: Write failing tests**: ASSET/LIABILITY without currency rejected; system accounts cannot be closed; closing with a non-zero balance or an open lot -> `ValidationError`; closing then posting to it -> `AccountClosedError`; reopening restores posting; rates are append-only (a correction needs `supersedesId`; the superseded rate no longer wins `lookupRate`); `rate <= 0` or `base == quote` rejected; every use case writes one audit row; VIEWER forbidden.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add account and exchange rate use cases`.

### Task D6: Ledger lifecycle (lock period, archive, balance assertions)

**Files:** Create `server/application/use-cases/{advance-locked-through,reopen-period,archive-ledger,declare-balance-assertion}.ts` + tests.

**Interfaces:**
```ts
advanceLockedThrough(deps, input: { ledgerId; actor; date: string }): Promise<void>;   // only moves forward (R12); must be <= today in the ledger timezone
reopenPeriod(deps, input: { ledgerId; actor; date: string; reason: string }): Promise<void>;   // moves back; OWNER only; audited with the reason
archiveLedger(deps, input: { ledgerId; actor }): Promise<void>;                        // OWNER only; ARCHIVED is final for writes
declareBalanceAssertion(deps, input: { ledgerId; actor; accountId: string; asOf: Date; nativeAmount: string; evidenceRef?: string }): Promise<void>;
```

- [ ] **Step 1: Write failing tests**: advancing backwards via `advanceLockedThrough` throws; `reopenPeriod` needs OWNER and a non-blank reason and writes `PERIOD_REOPENED` with before/after; a future date is rejected; after `archiveLedger` every write use case throws `LedgerArchivedError` and reads still work; an EDITOR cannot archive; assertions upsert per (account, asOf) and `nativeAmount` respects the currency scale.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add period lock, archive and balance assertion use cases`.

---

# Part E: integrity and end to end

### Task E1: RunIntegrityCheck (and the lot consumption check)

**Files:** Modify `server/domain/integrity/check.ts` (+ `check.test.ts`); Create `server/application/use-cases/run-integrity-check.ts` + test.

**Interfaces:**
```ts
// domain: IntegritySnapshot gains an optional field and IntegrityCode a member
consumptions?: readonly { lotId: string; qty: Decimal; costFunctional: Decimal }[];
type IntegrityCode = ... | "LOT_CONSUMPTION_MISMATCH";   // per lot: qtyInitial - qtyRemaining = sum(qty); costInitial - costRemaining = sum(cost)
// application
runIntegrityCheck(deps, input: { ledgerId; actor }): Promise<{ findings: IntegrityFinding[]; checkedEntries: number; auditHead?: string }>;   // scope.mode "read" with isolation REPEATABLE_READ_READ_ONLY
```
Needs `lots.allConsumptions()` on the port (add to B3's `LedgerTx`, fake and Prisma, plus contract test) and `entries.all()`, `audit.all()`, `assertions.all()`.

- [ ] **Step 1: Write failing tests**: domain: a lot whose consumptions do not add up to what left it -> `LOT_CONSUMPTION_MISMATCH`; clean data -> none. Application (fake): a ledger after several operations, a reversal and a correction returns `[]`; tampering the fake's state (an edited posting amount, a missing seq, a rewritten audit row) yields the matching codes; a non-member is rejected; the read run does not lock or write.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** (domain first, then the use case, then the Prisma `allConsumptions`). **Step 4: Run** `npm test` and `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(application): add RunIntegrityCheck and the lot consumption check`.

### Task E2: End to end on the real database, concurrency, docs

**Files:** Create `server/infrastructure/prisma/end-to-end.db.test.ts`, `server/infrastructure/prisma/concurrency.db.test.ts`; Modify `server/db/README.md`, and `package.json` only if a script is needed.

**Interfaces:** consumes every use case with `createUnitOfWork(db, { assumeRole: "ohmygold_app" })`.

- [ ] **Step 1: Write failing tests**: (a) scenario port of `server/domain/scenario.test.ts`: create ledger, accounts, rates, salary in USDC, conversion to ARS, an expense, a transfer between two USDC accounts, a correction and a reversal; then `runIntegrityCheck` returns `[]` and `verifyChain` passes; balances per account derived from SQL equal `computeBalances`; (b) idempotent replay through Prisma creates no extra rows in any table; (c) a rejected operation (stale rate) leaves row counts and `lastSeq` unchanged; (d) tier 2 (`describe.skipIf(!hasExternalDatabase())`): 20 concurrent `postOperation` calls on one ledger (distinct keys) produce `seq` 1..20 with no gaps, one linear audit chain and no negative lot; 10 concurrent calls with the **same** key and payload create exactly one operation; two concurrent expenses spending the same lot never exceed it (one succeeds, one gets `InsufficientLotsError`).
- [ ] **Step 2: Run** `npm run test:db -- server/infrastructure/prisma`. Expected: FAIL (a missing wiring or a real defect; if a defect appears in an earlier task, fix it there with a test first).
- [ ] **Step 3: Fix whatever the end-to-end run reveals** (smallest change per defect, each with its own failing test) and document the write side in `server/db/README.md` (unit of work, lock/seq protocol, the idempotency contract, test tiers, how to run tier 2).
- [ ] **Step 4: Run** `npm test`, `npm run test:db`, `npx eslint server`, `npx tsc --noEmit`; with `TEST_DATABASE_URL` set to a real Postgres, run `npm run test:db` again. Expected: PASS (tier 2 only when a real Postgres is available; say so explicitly in the PR if it was not run).
- [ ] **Step 5: Commit** `test(infrastructure): add end-to-end and concurrency coverage for the write side`.

---

## Carried forward (not in this plan)

Reports, net worth bridge, rate translation (R10, R18, R19), tRPC routers and Clerk session wiring (Plan 4); UI (5); Excel (6). Still open from Plan 2 and consciously not done here: M5 (per-currency netting in a DB trigger), foreign-currency LIABILITY lots, chronological FIFO replay (replaced by the chronology guard, decision 9), the RLS trust model (the application chooses `app.ledger_id`/`app.user_id` after checking membership), and a real Postgres 18 confirmation run before the first deploy.
