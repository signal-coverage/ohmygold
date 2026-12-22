# OhMyGold Plan 2: Per-Account Lots and Database Foundation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move FIFO lots from ledger-wide to per-account in the pure domain, then stand up the PostgreSQL foundation: Prisma 8 contract, migrations, and the database-level integrity hardening of the spec, proven by tests against a real database.

**Architecture:** Part A amends the pure domain (no I/O) so a lot belongs to the account holding the units; transfers move lots, and the temporary ledger-wide guards from Plan 1 are removed. Part B adds `server/db/`: a Prisma 8 data contract for the tables, hand-authored `rawSql` migration steps for triggers, grants and RLS, and a test harness that boots a throwaway Postgres. Repositories and use cases are Plan 3 and are out of scope here.

**Tech Stack:** TypeScript, Vitest 4, decimal.js (domain), Prisma 8 RC (`@prisma/orm-postgres` 8.0.0-rc.29, CLI `prisma` 8.0.0-rc.45), `pg`, `@prisma/dev` (PGlite-backed local Postgres) for tests, PostgreSQL 15+.

**Spec:** `docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md` (section 6 `Lot` and R20 were amended on 2026-12-22 for per-account lots). Previous plan: `docs/superpowers/plans/2026-12-22-ohmygold-domain-core.md`.

## Plan series (renumbered)

1. Domain core (done, PR `feat/domain-core`).
2. **This plan**: per-account lots + database foundation.
3. Repositories and use cases: Prisma mapping, `PostOperation`, `ReverseOperation`, `CorrectOperation`, `CreateLedger`, idempotency (R15), per-ledger lock and `seq` (R16), audit writes (R14), duplicate warning (R11), the SQL integrity check, Clerk membership.
4. Reports, net worth bridge (R10, R18, R19) and tRPC.
5. UI (wrapper components over HeroUI).
6. Excel import/export.

## Global Constraints

- Accounting correctness > data integrity > classification > features > aesthetics.
- Money is exact: `Decimal` in the domain, `numeric(38,18)` in the database. No JS `number` for money anywhere.
- Debits positive, credits negative. Half-even rounding at currency scale.
- The domain stays pure: no imports of `next`, `react`, `@prisma/*`, `pg` under `server/domain/` (`architecture.test.ts` enforces it). Database code lives under `server/db/`.
- Strict TDD: no production code without a failing test first. Conventional commits, no AI attribution lines. English for code, comments, SQL, docs.
- Run tests from `cd "C:/Users/Nico/Desktop/ohmygold"` (uppercase drive). Lint with `npx eslint server`, typecheck with `npx tsc --noEmit`. `tsconfig` target is ES2017 (no BigInt literals).
- Never read `.env`. Connection strings come from process env only; tests receive them through `TEST_DATABASE_URL` or the harness.
- Next.js 16 and Prisma 8 differ from training data: read `node_modules/next/dist/docs/` before any Next code, and the `prisma-8` skill references (`.claude/skills/prisma-8/references/`) before any Prisma change.
- Never reset or drop a database to fix a migration problem (Prisma 8 skill rule); author the migration that moves it forward.
- Database objects: all `ON DELETE RESTRICT`, composite `(ledgerId, id)` foreign keys on every child of a ledger-scoped table, UPDATE/DELETE/TRUNCATE rejected by trigger on `Operation`, `JournalEntry`, `Posting`, `AuditLog`, `ExchangeRate`.

## Decisions this plan makes (flag them in review)

- **Split**: Plan 2 stops at a hardened empty schema. Repositories, use cases, Clerk and tRPC are Plan 3 and later.
- **Test database**: Docker and Postgres are not installed on this machine, and the Neon MCP is not authorized. Two tiers: (1) `@prisma/dev` (PGlite-backed Postgres, no Docker) for schema, trigger and constraint tests; (2) tests that need a real server (roles, RLS, concurrency) run only when `TEST_DATABASE_URL` is set and are skipped otherwise. CI should provide a Postgres service for tier 2. Task B1 is a spike that verifies tier 1 actually works; its decision gate says what to do if it does not.
- **`npm test` stays domain-only and fast** (the Husky pre-commit hook runs it). Database tests are `*.db.test.ts`, excluded from `npm test`, run with `npm run test:db`.
- **Decimals at the Prisma boundary**: use `NumericString(38, 18)` (decimal text) so the domain's `decimal.js` is the only decimal type; the default `BigNumber` mapping would add a second library. Verified in B1.
- **`@prisma/client` 7 is removed** (nothing imports it; Prisma 8 owns the data layer).
- **Dropped from this plan, kept in the spec**: `Tag`, `OperationTag`, `Attachment`, `LedgerRateSetting`, reserved future tables. Add them when their features land.
- **Lots**: `Lot.accountId` is part of the key; liability accounts in a foreign currency hold no lots (R20 applies to assets only), unchanged from Plan 1.
- **Closed rule (R9)** returns to full strength: a closed account must have zero native and zero functional balance.

## Review Focus

Input classes the spec implies and the tests must pin (each has a test in the owning task):

1. A transfer of part of a lot: destination lots keep the original `acquiredAt` and cost, and moved cost equals the source decrease to the minor unit (A3).
2. A later spend from the destination account consumes in original-acquisition order, not transfer order (A3).
3. A backdated transfer cannot move a lot acquired after the transfer date (A3).
4. Reversing a transfer after the destination lot was partly spent is rejected, and after it was untouched restores the source lots exactly (A4).
5. An account emptied in native units has zero functional value; lots reconcile with both balances per account (A5).
6. A sealed `JournalEntry` cannot receive postings in a later transaction, and `TRUNCATE ... CASCADE` cannot wipe an immutable table (B5, B4).
7. A row in ledger A can never reference a row in ledger B through any foreign key (B3).
8. A `numeric(38,18)` value round-trips as the same decimal text (no float, no exponent) (B1, B3).

## File structure

```
server/domain/lots/lots.ts            modify: accountId, per-account FIFO, transferLots
server/domain/rules/*.ts              modify: use account lots; transfer moves lots
server/domain/rules/types.ts          modify: remove balances, InsufficientBalanceError
server/domain/rules/helpers.ts        modify: remove assertCanSpend
server/domain/reversal/reverse.ts     modify: remove balances/functionalCode guard
server/domain/integrity/check.ts      modify: lots, per-account invariant, closed rule
server/domain/testing/fixtures.ts     modify: makeLot, drop balances option
server/db/contract.prisma             create: data contract
server/db/contract.json|contract.d.ts generated by `prisma contract emit`, committed
server/db/migrations/                 create: planned + hand-authored migrations
server/db/client.ts                   create: db client factory
server/db/testing/harness.ts          create: throwaway database for tests
server/db/**/*.db.test.ts             create: database tests
prisma.config.ts, package.json, vitest.config.mts   modify
```

---

# Part A: per-account lots (pure domain)

### Task A1: Lots belong to an account

**Files:**
- Modify: `server/domain/lots/lots.ts`, `server/domain/lots/lots.test.ts`, `server/domain/testing/fixtures.ts`

**Interfaces:**
- Consumes: Plan 1 `Lot`, `LotConsumption`, `Decimal`, `Currency`.
- Produces:
  - `Lot` gains `accountId: string`.
  - `newLot(input: { id; accountId: string; currency; acquiredAt; qty; costFunctional; sourcePostingRef }): Lot`
  - `consumeFifo(lots: readonly Lot[], accountId: string, currency: string, qty: Decimal, functional: Currency, at: Date): { consumptions: LotConsumption[]; totalCost: Decimal; lots: Lot[] }` (only lots of that account)
  - `peekFifoCost(lots, accountId, currency, qty, functional, at): Decimal`
  - `LotConsumption` is unchanged; `InsufficientLotsError` message names the account.
  - Fixtures: `makeLot(o: { id: string; accountId: string; currency?: string; qty: string; cost: string; when: string }): Lot` (currency defaults to the account's currency from `makeAccounts()`), and `makeContext` no longer accepts `balances`.

- [ ] **Step 1: Write failing tests** in `lots.test.ts`: (a) FIFO ignores lots of another account holding the same currency; (b) `InsufficientLotsError` when the account has fewer units even though another account holds enough; (c) `newLot` stores `accountId`. Migrate the existing cases to the new signatures (account `bank-usdc`).
- [ ] **Step 2: Run** `npx vitest run server/domain/lots` Expected: FAIL (signature/type errors, new cases failing).
- [ ] **Step 3: Implement** the signatures above in `lots.ts`; filter `usable` by `accountId` and `currency`. Add `makeLot` to fixtures; remove the `balances` option and its default derivation from `makeContext`.
- [ ] **Step 4: Run** the lots tests. Expected: PASS. Other domain suites will fail to compile until A2 to A4; that is expected and A2 starts by listing them.
- [ ] **Step 5: Commit** `refactor(domain): key FIFO lots by account` (leave the tree red only across A1 to A4; do not push in between).

### Task A2: Rules create and consume lots in the right account

**Files:**
- Modify: `rules/opening-balance.ts`, `income.ts`, `conversion.ts`, `adjustment.ts`, `disposal.ts` and their tests; `rules/expense.ts` (call sites only).

**Interfaces:**
- Consumes: A1 signatures.
- Produces: no new exports. Behavior: lots are created in the receiving account (`accountId` = opening/income/adjustment account, conversion `to` account); `disposeAtCost` and the adjustment decrease consume `assetAccountId`'s lots only.

- [ ] **Step 1: Write failing tests** per rule: the created lot's `accountId` equals the receiving account; a disposal with the same currency held in another account fails with `InsufficientLotsError`; a conversion from `bank-usdc` does not consume lots of `wallet-usdc-2`.
- [ ] **Step 2: Run** `npx vitest run server/domain/rules` Expected: FAIL.
- [ ] **Step 3: Implement** by passing `accountId` through `newLot`, `consumeFifo`, `peekFifoCost` call sites. No behavior change beyond account scoping.
- [ ] **Step 4: Run** the rules tests except transfer. Expected: PASS.
- [ ] **Step 5: Commit** `feat(domain): create and consume lots in the holding account`.

### Task A3: Transfers move lots

**Files:**
- Modify: `server/domain/lots/lots.ts`, `server/domain/rules/transfer.ts`, `server/domain/rules/transfer.test.ts`

**Interfaces:**
- Consumes: A1, A2.
- Produces:
  - `transferLots(lots: readonly Lot[], p: { fromAccountId: string; toAccountId: string; currency: string; qty: Decimal; functional: Currency; at: Date; newId: () => string; sourcePostingRef: string }): { consumptions: LotConsumption[]; created: Lot[]; totalCost: Decimal; lots: Lot[] }`. It consumes FIFO from the source and creates, per consumption, one destination lot with the same `acquiredAt`, `qty = consumption.qty`, `costFunctional = consumption.costFunctional`. `lots` is the full list after consuming and appending.
  - `planTransfer` (unchanged signature) now returns `lotsCreated` (destination lots) and `consumptions` (source), postings carry `totalCost`; a functional-currency transfer creates and consumes nothing.

- [ ] **Step 1: Write failing tests** (Review Focus 1 to 3):
  - `transferLots` moving 40 of a lot `{qty 100, cost 120000}` leaves the source lot `{60, 72000}` and creates `{40, 48000, acquiredAt same}`; moved cost equals source decrease.
  - Partial rounding: a lot `{qty 3, cost 100.00}` moving 1 unit then 2 units never leaves a cent unaccounted (source remaining + moved = 100.00).
  - Spending from the destination after a transfer consumes the older-original-date lot first, even if it was transferred later than a lot already in the destination.
  - A lot acquired after the transfer `effectiveAt` is not movable: `InsufficientLotsError`.
  - `planTransfer`: postings are `[to +amount/+cost, from -amount/-cost]`, `lotsCreated.length === consumptions.length`, rate calls empty; the fee-first case still disposes the fee from the source account; moving more than the source account's lots throws `InsufficientLotsError`.
- [ ] **Step 2: Run** `npx vitest run server/domain/lots server/domain/rules/transfer` Expected: FAIL.
- [ ] **Step 3: Implement** `transferLots` on top of `consumeFifo`; use it in `planTransfer` after the fee disposal. `sourcePostingRef` is `"posting#0"` (destination posting index, as other rules do).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(domain): transfers move lots between accounts`.

### Task A4: Remove the ledger-wide mitigations; reversal of lot moves

**Files:**
- Modify: `rules/types.ts`, `rules/helpers.ts`, `reversal/reverse.ts`, `reverse.test.ts`, every rule file still importing `assertCanSpend`, `domain/index.ts`, `scenario.test.ts`

**Interfaces:**
- Consumes: A1 to A3.
- Produces: `PostingContext` without `balances`; `ReversalInput` without `balances` and `functionalCode`; `assertCanSpend` and `InsufficientBalanceError` deleted and removed from the barrel. Over-spending a foreign account is now `InsufficientLotsError` (plus ARS overdrafts allowed, product decision).

- [ ] **Step 1: Write failing tests** (Review Focus 4): reversing a transfer whose destination lot is untouched restores the source lots exactly (`qtyRemaining` and `costRemainingFunctional`) and voids the destination lots; if the destination lot was partly spent, `planReversal` throws `LotInUseError`; reversing a conversion into a lot that was partly spent throws `LotInUseError`. Replace the old balance-guard tests with `InsufficientLotsError` expectations.
- [ ] **Step 2: Run** `npx vitest run server/domain` Expected: FAIL on the new reversal cases and on compile errors from removed symbols.
- [ ] **Step 3: Implement** the removals and fix call sites. `planReversal` logic needs no change beyond deleting the overdraw guard (it already voids `lotsCreatedByOriginal` and restores consumptions). Update the end-to-end scenario to use per-account lots.
- [ ] **Step 4: Run** `npm test`. Expected: whole suite PASS; `npx eslint server` and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `refactor(domain): drop ledger-wide balance guards now that lots are per account`.

### Task A5: Integrity checker reconciles lots per account

**Files:**
- Modify: `server/domain/integrity/check.ts`, `check.test.ts`, `server/domain/index.ts`

**Interfaces:**
- Consumes: A1, `computeBalances`.
- Produces:
  - `IntegritySnapshot` gains `lots?: readonly Lot[]`.
  - `IntegrityCode` gains `LOT_BALANCE_MISMATCH`.
  - `CLOSED_ACCOUNT_NONZERO` now checks native and functional for every account.
  - `CURRENCY_INVARIANT` is now per account: a non-system foreign-currency ASSET account with zero native balance and non-zero functional balance.
  - When `lots` is provided, for each non-system foreign-currency ASSET account: sum of non-voided `qtyRemaining` must equal the native balance and sum of `costRemainingFunctional` must equal the functional balance, else `LOT_BALANCE_MISMATCH` (with `accountId`).

- [ ] **Step 1: Write failing tests** (Review Focus 5): a clean multi-operation scenario (opening, conversion, transfer, expense) returns `[]` with lots; a tampered `qtyRemaining` yields `LOT_BALANCE_MISMATCH`; a closed foreign account with zero native but non-zero functional yields `CLOSED_ACCOUNT_NONZERO`; an emptied account with leftover functional yields `CURRENCY_INVARIANT` for that account.
- [ ] **Step 2: Run** `npx vitest run server/domain/integrity` Expected: FAIL.
- [ ] **Step 3: Implement** in `check.ts` (replace `nativeOnly` shortcut and the currency-wide totals).
- [ ] **Step 4: Run** `npm test`, `npx eslint server`, `npx tsc --noEmit`. Expected: all clean.
- [ ] **Step 5: Commit** `feat(domain): reconcile lots with account balances in the integrity check`.

---

# Part B: database foundation

### Task B1: Spike: Prisma 8 wiring and a throwaway test database

This is a verification task. The Prisma 8 references were read, but nothing was run against a database on this machine. Its output decides the rest of Part B.

**Files:**
- Modify: `package.json`, `prisma.config.ts`, `vitest.config.mts`, `.gitignore`
- Create: `server/db/contract.prisma` (one throwaway model), `server/db/client.ts`, `server/db/testing/harness.ts`, `server/db/spike.db.test.ts`

**Interfaces:**
- Produces:
  - `startTestDatabase(): Promise<{ url: string; close(): Promise<void> }>`: uses `TEST_DATABASE_URL` when set (creating a uniquely named schema/database per run), else boots `@prisma/dev` (`startPrismaDevServer({ name })`, stateless) and returns its `prismaORMConnectionString`.
  - `createDb(url: string)`: the Prisma 8 `postgres({ contract, url })` client.
  - npm scripts `test:db` (`vitest run --project db` or equivalent) and `test` excluding `**/*.db.test.ts`.

- [ ] **Step 1: Read** `.claude/skills/prisma-8/references/quickstart.md`, `migrations.md`, `runtime.md`; note anything that contradicts the lines below and use the references as the authority.
- [ ] **Step 2: Dependencies.** Remove `@prisma/client`. Add pinned `8.0.0-rc.29`: `@prisma/orm-postgres`, `@prisma/orm-family-sql`, `@prisma/orm-framework`, `@prisma/orm-target-postgres`, `@prisma/orm-toolchain`; add `pg`, `@types/pg`, `temporal-polyfill`, `dotenv`, and dev `@prisma/dev` (`^0.25.2`). Run `npm install`. Expected: no ERESOLVE.
- [ ] **Step 3: `prisma.config.ts`** in the envelope form: keep `skills`, add `orm: ormConfig({ contract: "./server/db/contract.prisma", db: { connection: process.env["DATABASE_URL"]! }, migrations: { dir: "./server/db/migrations" } })` using `defineConfig as ormConfig` from `@prisma/orm-postgres/config`. The contract file starts with `// use prisma-8` and a `capabilities { +postgres18 +postgresDriver }` block (pick the capability matching what `@prisma/dev` runs; the references list `+postgres15` to `+postgres18`).
- [ ] **Step 4: Failing spike test** `spike.db.test.ts`: boot the database, apply the throwaway model's migration with the CLI (`prisma contract emit`, `prisma migration plan --name spike`, self-emit, `prisma db migrate` via `execFile`), then write and read back the exact string `"12345678901234567890.123456789012345678"` through a `NumericString(38, 18)` column, and execute ``tx.raw.sql`SELECT set_config('app.ledger_id', ...)` `` plus `pg_advisory_xact_lock` inside `db.transaction`. Also assert a hand-written `rawSql` migration step creating a trigger on the throwaway table is enforced (insert allowed, update rejected).
- [ ] **Step 5: Run** `npm run test:db`. Expected: FAIL first (nothing exists), then fix wiring until PASS. If `@prisma/dev` cannot run the CLI migrations, triggers or `numeric(38,18)`, apply the **decision gate**: stop and report to the user with the exact failure; the fallback is tier 2 only (`TEST_DATABASE_URL` against a user-provided Postgres, e.g. a Neon branch or a local install), with database tests skipped otherwise. Do not continue Part B on guesses.
- [ ] **Step 6: Delete** the throwaway model and its migration; keep the harness and client. Run `npm test` (domain only, still green).
- [ ] **Step 7: Commit** `chore(db): wire Prisma 8 and a throwaway Postgres test harness`.

### Task B2: Identity, catalog and chart of accounts

**Files:**
- Modify: `server/db/contract.prisma`; Create: migration `server/db/migrations/…_identity_catalog/`, `server/db/schema-identity.db.test.ts`

**Interfaces:**
- Produces models (namespace `public`, snake_case `@@map` names): `Ledger` (functionalCurrency, timezone, `lockedThrough` date?, status, `lastSeq` bigint, `sourceExportCode?`), `LedgerMember`, `Currency` (code, name, kind, scale, nullable `ledgerId`), `ExchangeRate` (append-only columns as spec, `supersedesId?`), `Account` (all spec columns; `(ledgerId, id)` unique), plus `createdAt`/`createdBy` on every table. Money columns are `NumericString(38, 18)`.

- [ ] **Step 1: Write failing tests**: valid inserts succeed; an `Account` referencing a currency/parent of another ledger is rejected by the composite FK; deleting a referenced `Currency` is rejected (RESTRICT); `Account` kind and status check constraints reject unknown values; `ASSET/LIABILITY` account without `currencyId` is rejected by a `@@check`.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL.
- [ ] **Step 3: Author** the PSL, `prisma contract emit`, `prisma migration plan --name identity_catalog`, review the SQL, self-emit, apply. Declare check constraints with `@@check(expression: sql\`...\`, name: ...)`. If composite FKs are rejected by `contract emit`, record the exact error and stop (decision gate: composite FKs are a spec requirement, section 6).
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): identity, currency catalog and chart of accounts schema`.

### Task B3: Journal, lots, assertions and audit tables

**Files:**
- Modify: `server/db/contract.prisma`; Create: migration `…_journal/`, `server/db/schema-journal.db.test.ts`

**Interfaces:**
- Produces models: `Operation` (all spec columns, `payload` jsonb, unique `(ledgerId, idempotencyKey)`, partial unique on `reversesOperationId`, partial unique `(ledgerId, externalRef)` where not null, `recordedAt` default `now()`), `JournalEntry` (`seq`, unique `(ledgerId, seq)`, `createdTxid` default `pg_current_xact_id()`), `Posting` (amount, functionalAmount, rate snapshot columns, `rateOrigin` TABLE | USER_OVERRIDE | DERIVED, plus the domain's rate `source` text), `Lot` (`accountId`, `costRemainingFunctional`, `voided`), `LotConsumption`, `BalanceAssertion`, `AuditLog` (`seq`, `prevHash`, `hash`), `ImportRecord`. Every child carries `ledgerId` and uses composite FKs `(ledgerId, id)`.

- [ ] **Step 1: Write failing tests** (Review Focus 7 and 8): a `Posting` pointing at an entry or account of another ledger is rejected; a `Lot` whose `accountId` belongs to another ledger is rejected; duplicate `(ledgerId, idempotencyKey)` rejected; two reversals of one operation rejected; `numeric(38,18)` round trip of `"0.000000000000000001"` and `"-99999999999999999999.999999999999999999"` returns identical text; `LotConsumption` referencing a lot of another ledger rejected.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL.
- [ ] **Step 3: Author** PSL and migration as in B2 (`prisma migration plan --name journal`). Partial unique indexes that PSL cannot express go into the migration as `rawSql` steps.
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): journal, lots, assertions and audit log schema`.

### Task B4: Immutability triggers

**Files:**
- Create: migration `…_immutability/migration.ts` (hand-authored `rawSql` steps), `server/db/immutability.db.test.ts`

**Interfaces:**
- Produces: function `ledger_reject_mutation()` raising `check_violation`-class errors, and for each of `Operation`, `JournalEntry`, `Posting`, `AuditLog`, `ExchangeRate`, `LotConsumption`: a `BEFORE UPDATE OR DELETE` row trigger and a `BEFORE TRUNCATE` statement trigger. Each step has a postcheck-free `precheck` and an idempotent `CREATE OR REPLACE` / `DROP TRIGGER IF EXISTS` form.

- [ ] **Step 1: Write failing tests**: for each table, UPDATE, DELETE, TRUNCATE and `TRUNCATE ... CASCADE` from a parent fail (Review Focus 6); INSERT still works.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL (mutations succeed).
- [ ] **Step 3: Author** the migration with `this.operations` returning `rawSql` steps (`operationClass: "additive"`), render with `prisma migration new --name immutability`, self-emit with `node …/migration.ts`, apply with `prisma db migrate`.
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): reject update, delete and truncate on immutable tables`.

### Task B5: Entry integrity triggers

**Files:**
- Create: migration `…_entry_integrity/`, `server/db/entry-integrity.db.test.ts`

**Interfaces:**
- Produces:
  - Deferred `CONSTRAINT TRIGGER` on `Posting` insert: for the affected entry, `SUM(functionalAmount) = 0` at commit.
  - `BEFORE INSERT` trigger on `Posting`: its entry's `createdTxid` must equal `pg_current_xact_id()` (sealing, Review Focus 6).
  - `BEFORE INSERT` trigger on `Posting`: account currency matches posting currency for ASSET/LIABILITY (R3); `functionalAmount` equals `round_half_even(amount * rate, functional scale)` within one minor unit, and `rate = 1` when currency is the ledger functional one (R4); amount scale does not exceed the currency `scale` (R7).
  - `BEFORE INSERT` trigger on `Operation`: `effectiveDate` equals the local date of `effectiveAt` in the ledger timezone (R17).
  - `BEFORE UPDATE` triggers: `Ledger.functionalCurrencyId`, `Account.currencyId`, `Account.ledgerId` immutable; `Currency.scale` immutable once referenced; system catalog currencies immutable.

- [ ] **Step 1: Write failing tests**: an unbalanced entry fails at COMMIT; a balanced one commits; inserting a posting into an entry created in an earlier transaction fails; wrong account currency, wrong `functionalAmount`, excess scale and wrong `effectiveDate` each fail; changing the immutable columns fails.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL.
- [ ] **Step 3: Author** the migration. PGlite has no guarantee for `pg_current_xact_id()` / deferred constraint triggers: if the spike harness lacks them, mark these tests tier 2 (`TEST_DATABASE_URL`) and say so in the commit message.
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): enforce entry balance, sealing, rate and scale rules in the database`.

### Task B6: Lot guards

**Files:**
- Create: migration `…_lot_guards/`, `server/db/lot-guards.db.test.ts`

**Interfaces:**
- Produces: check constraints on `Lot` (`0 <= qtyRemaining <= qtyInitial`, `costRemainingFunctional >= 0`, `qtyRemaining = 0 => costRemainingFunctional = 0`, `voided => qtyRemaining = 0`); a `BEFORE UPDATE` trigger on `Lot` allowing changes only to `qtyRemaining`, `costRemainingFunctional`, `voided`.

- [ ] **Step 1: Write failing tests**: each constraint violated is rejected; changing `acquiredAt`, `accountId`, `qtyInitial` is rejected; reducing `qtyRemaining` with matching cost is allowed.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL.
- [ ] **Step 3: Author** the constraints as `@@check` in PSL where expressible, the trigger as `rawSql`.
- [ ] **Step 4: Run** `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): guard lot invariants`.

### Task B7: Roles, grants and row-level security (tier 2)

**Files:**
- Create: migration `…_roles_rls/`, `server/db/roles-rls.db.test.ts` (skipped unless `TEST_DATABASE_URL` is set)

**Interfaces:**
- Produces: role `ohmygold_app` (no login password stored in the repo; created idempotently, password set outside migrations), grants: `SELECT, INSERT` on immutable tables; `SELECT, INSERT, UPDATE` on `Ledger`, `LedgerMember`, `Account`, `Lot`, `BalanceAssertion`, `ImportRecord` (columns per table documented in the migration); `SELECT` on Prisma's `prisma.signatures` so the runtime contract check works; no `TRUNCATE`, `DELETE`, or trigger ownership. `ENABLE ROW LEVEL SECURITY` plus a `ledger_isolation` policy on every ledger-scoped table using `current_setting('app.ledger_id', true)`.

- [ ] **Step 1: Write failing tests** (run as `ohmygold_app` through `SET ROLE`): `DELETE`/`TRUNCATE`/`ALTER TABLE ... DISABLE TRIGGER` fail; reads without `app.ledger_id` return no rows; with `SET LOCAL app.ledger_id = 'A'` only ledger A rows are visible and inserting a row for ledger B is rejected; the owner role still passes migrations.
- [ ] **Step 2: Run** `TEST_DATABASE_URL=… npm run test:db` Expected: FAIL.
- [ ] **Step 3: Author** the migration with `rawSql` (roles are cluster-level and the Prisma docs say nothing about `CREATE ROLE` inside the migration transaction: if it fails there, create the role in the harness/provisioning script and have the migration only `GRANT`; record which in the migration header).
- [ ] **Step 4: Run** the tier 2 command. Expected: PASS; without `TEST_DATABASE_URL` the file reports skipped.
- [ ] **Step 5: Commit** `feat(db): app role, grants and row-level security`.

### Task B8: Migration hygiene and documentation

**Files:**
- Create: `server/db/README.md`, `server/db/migrations.db.test.ts`
- Modify: `package.json` (scripts `db:emit`, `db:migrate`, `prebuild` running `prisma contract emit`), `.github/` CI note only if a workflow already exists

**Interfaces:**
- Produces: a test that applies all migrations to an empty database and then runs `prisma db verify --strict` (`--strict` only if the references confirm the flag; otherwise non-strict) with no findings, plus a test that the committed `contract.json`/`contract.d.ts` equal a fresh emit.

- [ ] **Step 1: Write failing tests** as described.
- [ ] **Step 2: Run** `npm run test:db` Expected: FAIL (drift or missing scripts).
- [ ] **Step 3: Implement** the scripts and a short README: how to emit, plan, hand-author `rawSql`, self-emit, migrate; why `db update` must never be used on a hardened database; the two test tiers; the hardening matrix (which rule lives in which migration).
- [ ] **Step 4: Run** `npm test` and `npm run test:db`. Expected: both PASS.
- [ ] **Step 5: Commit** `docs(db): document the migration workflow and verify drift`.

---

## Carry-forward for Plan 3 (not in this plan)

Reversal dates unbounded; `executedFunctional` ignored when one leg is functional; currency matched by code only; rate edge cases (direct beats a newer inverse, ties, rate <= 0, override > 18 dp); `en-CA` date formatting dependence and invalid `Date` reported as `InvalidTimezoneError`; integrity gaps (double reversal, reversal of a reversal, functional rate == 1, empty entry); `Map`/`Set` serialize as `{}` in `canonicalJson`; FX Clearing modelled as ASSET (phantom value in net worth, decide in Plan 4); the R21 "assumed at market" flag is not persisted (carry it in `Operation.payload`); positional `sourcePostingRef` strings map to `sourcePostingId` when persisting; `SystemAccounts.fees` unused; use cases must call `assertPostable` with every final account (rounding, FX, clearing included); DB-side integrity check (SQL form of `checkIntegrity`); idempotency, per-ledger lock (use `forNoKeyUpdate` or `pg_advisory_xact_lock`, never `forUpdate` on the ledger row, which deadlocks with child inserts), audit chain writes.

## Self-review

- **Spec coverage:** per-account lots (section 6, R20) A1 to A5; DB triggers, roles, composite FKs, deferred zero-sum, RLS (section 6 "Integrity enforced in the database") B2 to B7; scale and rounding checks (R4, R7) B5; `effectiveDate` check (R17) B5. Not covered here by design: R8, R11, R14 to R16 (Plan 3), reports (Plan 4), UI, Excel.
- **Type consistency:** `consumeFifo`/`peekFifoCost` take `accountId` second everywhere; `transferLots` returns `created`; `makeLot` is the only lot helper in tests; `LOT_BALANCE_MISMATCH` is added to `IntegrityCode` in A5 only.
- **Risks that need a human:** B1's decision gate (does `@prisma/dev` run the Prisma 8 CLI and triggers?), composite FK support in PSL (undocumented), `CREATE ROLE` inside a migration, and where tier 2 Postgres runs in CI.
