# OhMyGold Plan 4: Read Side, Reports and the tRPC API

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the ledger readable and reachable: the reports of spec section 9 (balances, net worth, income vs expense, realized FX, cash flow, account statement, net worth bridge, journal), the settings and discovery reads the UI needs, the write-side gaps Plan 3 deferred, and a tRPC API with Clerk authentication on top of all of it.

**Architecture:** Report maths are pure functions in `server/domain/reports/` (entries, rates and accounts in, decimal-string DTOs out). Read use cases in `server/application/use-cases/` load a consistent snapshot through new read ports and call them. A composition root, tRPC context, error mapping and routers live in `server/api/` (outside the layers that forbid `@trpc`, `@clerk` and `next`); a thin Next route handler, the Clerk `proxy.ts` and the client provider wire it into the app.

**Tech Stack:** TypeScript, Vitest 4, Zod 4, decimal.js (domain only), Prisma 8 RC, tRPC 11 + `@tanstack/react-query` 5 (installed), `@clerk/nextjs` 7 (installed), Next 16.5.3.

**Spec:** `docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md` (sections 7 R10, R12, R15, R17 to R19, 9, 10). Previous plans: domain core, per-account lots and schema, use cases and repositories.

## Plan series

1 to 3 done. 4. **This plan.** 5. UI (`2026-12-23-ohmygold-ui.md`). 6. Excel import/export (`2026-12-23-ohmygold-excel.md`).

## Global Constraints

- Accounting correctness > data integrity > classification > features > aesthetics.
- Money is exact: `Decimal` in the domain, decimal **text** at every boundary (DB, DTOs, tRPC). `toFixed()`, never `toString()`. No JS `number` for money, including report totals.
- Debits positive, credits negative inside the domain; report DTOs state their own sign convention (income and liabilities are shown as positive magnitudes where the line is named so).
- `server/domain/` stays pure. `server/application/` may import only `@/server/domain`, `zod` and `node:*`. Only `server/infrastructure/` may import `@prisma/*`, `pg` or `@/server/db`. `@trpc`, `@clerk` and `next` may only be imported from `server/api/` and `app/`. Architecture tests enforce this; extend them for `server/api/`.
- Strict TDD: no production code without a failing test first. Conventional commits, no AI attribution lines. English for code, comments, SQL and docs.
- Run from `cd "C:/Users/Nico/Desktop/ohmygold"`. `npm test` (fast, in the Husky hook), `npm run test:db` (`*.db.test.ts`, embedded PGlite), `npx eslint server app`, `npx tsc --noEmit`. `tsconfig` target is ES2017 (no BigInt literals).
- Never read `.env*`. Connection strings and Clerk keys come from process env only (`DATABASE_URL`, `CLERK_*`).
- Read before touching Prisma: `.claude/skills/prisma-8/references/` and `server/db/README.md`. Read `node_modules/next/dist/docs/` before any Next code (AGENTS.md: Next 16 has breaking changes; middleware is `proxy.ts`; `cacheComponents` is on).
- Every new `LedgerTx` port method needs an in-memory implementation, a Prisma implementation and store-contract coverage (`runStoreContract`). Any contract change needs `npm run db:emit`, a migration and the matrix update in `server/db/migrations.db.test.ts`.

## Decisions this plan makes (flag them in review)

1. **Reports load the whole ledger.** Read use cases call `entries.all()`, `operations.all()`, `rates.all()` and `accounts.info()` inside one `REPEATABLE_READ_READ_ONLY` run (same shape as `runIntegrityCheck`) and aggregate in memory. Exact, simple, and consistent with the snapshot. SQL aggregates are deferred until a ledger is large enough to need them.
2. **One valuation policy.** A report values at one rate source (the ledger's `defaultRateSource`) and one `maxAge` (`rateMaxAgeDays`), via the existing `lookupRate` (never future, never silently stale). A line whose rate is missing or stale is **not** valued silently: it appears in `unvalued` with the reason, the report is `complete: false`, and totals cover only valued lines.
3. **Rounding.** A valued line is rounded half-even to the display currency scale; totals are the sum of the rounded lines, so every report foots.
4. **Report dates.** Ranges are local dates `[from, to]` inclusive in the ledger timezone. "Closing rate of the report date" means the latest rate at or before the end of `to` in that timezone. `asOf` for balances defaults to now; entries with `effectiveAt > asOf` are excluded (R17).
5. **R18 as-of `recordedUpTo`.** Every report takes an optional `recordedUpTo`: entries are kept when their operation's `recordedAt <= recordedUpTo` and rates when `createdAt <= recordedUpTo`.
6. **Bridge definitions** (functional currency, exact). `book(t)` = sum of functional balances of non-system ASSET and LIABILITY accounts. `market(t)` = sum of native balances valued at the closing rate. `unrealized(t) = market(t) - book(t)`. Because every entry balances, `delta book = income - expenses + realized FX + equity and opening`, where income and expenses exclude the realized FX accounts. Bridge: `delta market = income - expenses + realizedFx + equityAndOpening + delta unrealized`. It must reconcile to the minor unit; the integrity check asserts the book identity over the whole history. In a display currency, flow lines are translated at their entry date and `translationDifference` is the labelled residual (R19).
7. **Cash flow** = per month, the net functional change of non-system ASSET accounts per entry, split into inflows (positive entries) and outflows (negative entries). Transfers net to zero by construction.
8. **R15 for the three keyless mutations uses client-generated ids, not a key table.** `createAccount` and `addExchangeRate` take an optional client `accountId` / `rateId`: same id and same payload returns the original, same id and another payload is `IdempotencyConflictError`. `declareBalanceAssertion` becomes a no-op (no audit row) when the stored assertion is identical.
9. **R12 for corrections.** `correctOperation` takes `redateIfLocked?: boolean`; when set and the replacement falls inside the locked period, it is dated at the first instant of the first open local day (its own time of day is dropped).
10. **Authentication.** The tRPC context carries `userId` from Clerk's `auth()`. Every procedure is protected. Membership is checked by the unit of work (existing). Tests inject the context directly; no Clerk keys are needed to run them.
11. **No server actions.** The UI will use tRPC through the React Query provider only.

## Review Focus

- A report on a ledger with a missing or stale rate must say so (`unvalued`, `complete: false`) instead of dropping the line or throwing.
- A reversed pair must net to zero in every report, and the pair must still be listed in the statement and the journal (R10).
- Future-dated entries must not appear in "current" balances but must appear in the journal.
- `recordedUpTo` in the past must reproduce an earlier report exactly, including a later reversal being absent.
- tRPC must never leak `Decimal` objects, `Date` objects as non-ISO strings, or internal error messages from the database.
- A user who is not a member must get FORBIDDEN, never an empty report.
- Two concurrent calls with the same client id must create one account or rate.
- Non-UUID ids must be a validation error, not a database cast error.

## File structure

- Create `server/domain/reports/` (`scope.ts`, `valuation.ts`, `balances.ts`, `net-worth.ts`, `flows.ts`, `statement.ts`, `bridge.ts`, `index.ts`, tests) and re-export from `server/domain/index.ts`. Add `endOfLocalDate` to `server/domain/time/`.
- Modify `server/application/ports.ts`, `testing/memory-store.ts`, `testing/store-contract.ts`, `server/infrastructure/prisma/store/*.ts`, `unit-of-work.ts`.
- Create read use cases under `server/application/use-cases/` (`get-balances.ts`, `get-net-worth.ts`, `get-income-expense.ts`, `get-cash-flow.ts`, `get-account-statement.ts`, `get-net-worth-bridge.ts`, `get-journal.ts`, `list-ledgers.ts`, `get-ledger-overview.ts`, `set-display-currency.ts`, `list-accounts.ts`, `list-rates.ts`, `reports-shared.ts`).
- Create `server/api/` (`composition.ts`, `trpc.ts`, `errors.ts`, `routers/*.ts`, `root.ts`, tests) and `app/api/trpc/[trpc]/route.ts`, `proxy.ts`, `lib/trpc/` client provider.

---

## Part A: Read ports

### Task A1: Read ports on `LedgerTx`

**Files:** modify `server/application/ports.ts`, `testing/memory-store.ts`, `testing/store-contract.ts`, `server/infrastructure/prisma/store/{accounts,members,operations,rates}.ts`.

**Interfaces:**
- Produces: `AccountInfo = Account & { subtype: string; parentId?: string; systemKey?: string }`; `accounts.info(): Promise<AccountInfo[]>` (ordered by name, id); `operations.all(): Promise<OperationRecord[]>` (ordered by `recordedAt`, id); `rates.all(): Promise<ExchangeRate[]>` (ordered by `effectiveAt`, id; superseded included); `members.list(): Promise<{ userId: string; role: Role; displayCurrency?: string }[]>`; `members.displayCurrency(userId): Promise<string | null>`; `members.setDisplayCurrency(userId, code | null): Promise<void>` (write mode only; code must exist in `currencies`).

- [ ] **Step 1: Write failing contract tests** in `store-contract.ts`: `info()` returns subtype, parent and systemKey for seeded accounts; `operations.all()` ordering and that reversal links survive; `rates.all()` includes a superseded rate; display currency round-trips, `null` clears it, an unknown code throws.
- [ ] **Step 2: Run** `npx vitest run server/application/testing server/infrastructure/prisma/store` (memory then `npm run test:db`). Expected: FAIL (methods missing).
- [ ] **Step 3: Implement** the methods in the memory store and in Prisma (ORM lane; `displayCurrencyId` joins `currency.code`).
- [ ] **Step 4: Run** the same suites. Expected: PASS. Commit `feat(application): add read ports for accounts, operations, rates and members`.

### Task A2: `UnitOfWork.listLedgers`

**Files:** modify `ports.ts`, `memory-store.ts`, `store-contract.ts`, `server/infrastructure/prisma/unit-of-work.ts`, `server/application/testing/deps.ts` if needed.

**Interfaces:**
- Produces: `UnitOfWork.listLedgers(actor: Actor): Promise<LedgerSummary[]>` with `LedgerSummary = { id, name, functionalCurrency: string, timezone, status, role: Role, lockedThrough?: string }`, ordered by name, id. Runs without a ledger scope: one read transaction with `app.user_id` set and the app role assumed; it relies on the existing discovery RLS policies (`member_ledgers`, `own_membership`).

- [ ] **Step 1: Failing tests:** a user sees only the ledgers they belong to with the right role; a stranger sees `[]`; an archived ledger is listed with `status: "ARCHIVED"` (contract suite, both stores).
- [ ] **Step 2: Run, expect FAIL. Step 3: Implement** (raw SQL joining `ledger_member`, `ledger`, `currency`; the memory store iterates its state). **Step 4: Run, expect PASS.** Commit `feat(application): list the ledgers a user belongs to`.

---

## Part B: Report maths (domain, pure)

Every task: tests first with hand-computed fixtures built from `PostedEntry` values (see `server/domain/testing/`), then the function, then commit `feat(domain): ...`.

### Task B1: Scope, time and balances

**Files:** create `server/domain/reports/{scope,balances}.ts` and tests; modify `server/domain/time/` and `server/domain/index.ts`.

**Interfaces:**
- Produces: `endOfLocalDate(date: string, tz: string): Date` (last millisecond of that local day, DST-safe); `visibleEntries(entries, recordedAtByOperation: ReadonlyMap<string, Date>, scope: { asOf: Date; recordedUpTo?: Date }): PostedEntry[]`; `visibleRates(rates, recordedUpTo?): ExchangeRate[]`; `nativeBalances(entries, accounts: readonly AccountInfo-like[]): BalanceLine[]` where `BalanceLine = { accountId, name, kind, currency?, native: string, functional: string }` (non-empty accounts only, debit-positive, closed accounts included while non-zero).

- [ ] Tests: `endOfLocalDate` on a DST day in `America/Argentina/Buenos_Aires` and `Europe/Madrid`; future-dated entry excluded, journal keeps it; `recordedUpTo` drops a later reversal and a later rate; reversed pair nets to zero in `nativeBalances`; empty accounts omitted.

### Task B2: Valuation and net worth

**Files:** create `valuation.ts`, `net-worth.ts` and tests.

**Interfaces:**
- Produces: `ValuationPolicy = { source: string; maxAgeMs: number }`; `valueAmount(rates, amount: Decimal, from: string, to: string, at: Date, policy, scale: number): { value: string; rate: RateSnapshot } | { unvalued: "RATE_NOT_FOUND" | "RATE_STALE" }`; `netWorth(input: { accounts, balances, display: Currency, rates, asOf, policy }): NetWorthReport` with `NetWorthReport = { asOf: string; displayCurrency: string; basis: { rateSource: string; valuation: "closing rate" }; lines: { accountId, name, kind, currency, native, rate?: string, rateOrigin?, value?: string }[]; total: string; complete: boolean; unvalued: { accountId, currency, reason }[] }`. Only non-system ASSET and LIABILITY accounts; liabilities carry negative values.

- [ ] Tests: same-currency line is identity; a USDC line at 1200; inverse (DERIVED) rate is labelled; stale and missing rates go to `unvalued` and `complete: false`; rounding half-even and total equals the sum of rounded lines; liability reduces the total; display currency equal to functional works.

### Task B3: Flows (income vs expense, realized FX, cash flow)

**Files:** create `flows.ts` and tests.

**Interfaces:**
- Produces: `incomeExpense(input: { entries, accounts, timezone, from, to, display: Currency, functional: Currency, rates, policy }): IncomeExpenseReport` = `{ from, to, displayCurrency, basis, months: { month: "YYYY-MM"; income: string; expense: string; net: string }[]; categories: { accountId, name, kind, parentId?, byMonth: Record<string, string>, total: string }[]; realizedFx: { byMonth: Record<string, string>; total: string }; totals: { income, expense, net }; complete: boolean; unvalued: ... }`. Income and expense are positive magnitudes. Realized FX gain and loss accounts are excluded from categories and reported on their own line (gain positive, loss negative). Flows convert functional to display at the entry's own date. Transfers never appear because they touch no INCOME or EXPENSE account.
- Produces: `cashFlow(input): { months: { month; inflow: string; outflow: string; net: string }[]; total: ...; currency: string }` in functional currency (decision 7).

- [ ] Tests: salary then expense across two months; a reversed expense nets the category to zero; a conversion shows realized FX only on the FX line; a transfer contributes nothing to income or expense and net zero to cash flow; month bucketing uses the ledger timezone near midnight UTC; display translation uses the entry-date rate and flags a missing one.

### Task B4: Account statement

**Files:** create `statement.ts` and tests.

**Interfaces:**
- Produces: `accountStatement(input: { entries, operations: ReadonlyMap<string, { description: string; type: string }>, account, from?, to?, timezone }): { accountId, currency?, opening: { native: string; functional: string }; lines: { date: string; entryId; operationId; seq; kind: "POSTING" | "REVERSAL"; description: string; type: string; native: string; functional: string; runningNative: string; runningFunctional: string }[]; closing: ... }`. Ordered by `seq`, then posting position. Reversal pairs are both listed. `opening` is the balance of entries before `from`.

- [ ] Tests: running balance after each line; opening balance carries entries before `from`; a reversed pair appears twice and the running balance returns to its prior value; two postings of one entry on the same account both appear.

### Task B5: Net worth bridge and the integrity assertion

**Files:** create `bridge.ts` and tests; modify `server/domain/integrity/check.ts` and its test.

**Interfaces:**
- Produces: `netWorthBridge(input: { entries, accounts, timezone, from, to, functional: Currency, display: Currency, rates, policy }): NetWorthBridge` = `{ from, to, currency: string; opening: string; closing: string; lines: { income, expenses, realizedFx, equityAndOpening, unrealizedFxChange, translationDifference?: string }; reconciles: boolean; complete: boolean; unvalued: ... }`. `opening` and `closing` are market net worth (decision 6).
- Produces: new `IntegrityCode` `NET_WORTH_BRIDGE_MISMATCH`: over all entries, `book` must equal `income - expenses + realizedFx + equityAndOpening` exactly.

- [ ] Tests: a scenario with income, expense, a USDC purchase, a rate move (unrealized), a sale (realized) and an opening balance reconciles to zero residual; display currency adds a translation difference that makes `closing - opening` reconcile; a tampered snapshot (one posting changed by a minor unit) raises `NET_WORTH_BRIDGE_MISMATCH` and `ENTRY_NOT_BALANCED`.

---

## Part C: Read use cases

All read use cases follow `runIntegrityCheck`: `uow.run({ ledgerId, actor, mode: "read" }, fn, { isolation: "REPEATABLE_READ_READ_ONLY" })`, throw `LedgerNotFoundError` when the ledger is missing, validate input with `parseInput`, and return JSON-safe DTOs (strings, no `Decimal`, no `Date`).

### Task C1: Balances, net worth, statement, journal

**Files:** create `reports-shared.ts` (loads the snapshot, builds the `ValuationPolicy`, resolves the display currency: input, else member setting, else functional), `get-balances.ts`, `get-net-worth.ts`, `get-account-statement.ts`, `get-journal.ts` and tests.

**Interfaces:**
- Produces: `getBalances(deps, { ledgerId, actor, asOf?, recordedUpTo? }): { asOf: string; lines: BalanceLine[] }`; `getNetWorth(deps, { ledgerId, actor, asOf?, displayCurrency?, recordedUpTo? }): NetWorthReport`; `getAccountStatement(deps, { ledgerId, actor, accountId, from?, to?, recordedUpTo? })`; `getJournal(deps, { ledgerId, actor, from?, to?, accountId?, cursor?, limit? (default 50, max 200) }): { items: { operationId, entryId, seq, effectiveAt: string, recordedAt: string, type, description, kind, reversesOperationId?, supersedesOperationId?, postings: { accountId, accountName, currency, amount, functionalAmount, rate, rateSource, rateOrigin }[] }[]; nextCursor?: string }` (newest first, includes future-dated entries and reversals).

- [ ] Tests (in-memory world from `testing/posting-world.ts`): non-member gets `NotAMemberError`; archived ledger is readable; unknown ledger `LedgerNotFoundError`; `recordedUpTo` reproduces an earlier net worth after a later reversal; journal pagination is stable and complete; statement for an unknown account `AccountNotFoundError`.

### Task C2: Income vs expense, cash flow, bridge, discovery and settings

**Files:** create `get-income-expense.ts`, `get-cash-flow.ts`, `get-net-worth-bridge.ts`, `list-ledgers.ts`, `get-ledger-overview.ts`, `set-display-currency.ts`, `list-accounts.ts`, `list-rates.ts` and tests; modify `run-integrity-check.ts` only if the bridge needs the new snapshot fields.

**Interfaces:**
- Produces: `getIncomeExpense`, `getCashFlow`, `getNetWorthBridge` (inputs: `{ ledgerId, actor, from, to, displayCurrency?, recordedUpTo? }`, local dates `YYYY-MM-DD`, `from <= to` else `ValidationError`); `listLedgers(deps, { actor }): LedgerSummary[]`; `getLedgerOverview(deps, { ledgerId, actor }): { ledger: {...}; role; displayCurrency: string; currencies: { code, name, kind, scale }[]; members: { userId, role }[] }`; `setDisplayCurrency(deps, { ledgerId, actor, currency: string | null }): void` (any member, including VIEWER: it is a per-user presentation setting; it takes a write transaction but writes no audit row and never touches the journal, R8); `listAccounts(deps, {ledgerId, actor}): AccountInfo[]` with balances omitted; `listRates(deps, {ledgerId, actor}): RateDto[]`.

- [ ] Tests: a VIEWER can set their display currency and cannot post; `setDisplayCurrency` with an unknown code is `ValidationError`; `getNetWorthBridge` over a ledger with a reversal reconciles; each report rejects `from > to`.

---

## Part D: Write-side gaps from Plan 3

### Task D1: Client ids for accounts and rates, idempotent assertions (R15)

**Files:** modify `create-account.ts`, `add-exchange-rate.ts`, `declare-balance-assertion.ts` and their tests; `store/accounts.ts`, `store/rates.ts` if the insert must accept a given id.

**Interfaces:** `createAccount` input gains `accountId?: string` (uuid); `addExchangeRate` gains `rateId?: string`. Results unchanged (`{ accountId }`, `{ rateId }`) plus `replayed: boolean`.

- [ ] Tests: replay with the same id and payload returns the original with `replayed: true` and writes no row, no audit row; same id and a different payload throws `IdempotencyConflictError`; an id that belongs to another ledger conflicts; a second identical `declareBalanceAssertion` writes no audit row and an updated amount still does; ten concurrent same-id creates (DB tier) leave one row.

### Task D2: Redate a correction after the lock, UUID validation, Taxes account

**Files:** modify `correct-operation.ts`, the input schemas of every use case that takes `operationId` or `accountId`, `system-keys.ts`, `create-ledger.ts` and their tests.

**Interfaces:** `CorrectOperationInput.redateIfLocked?: boolean`; `SYSTEM_KEYS.TAXES` (kind EXPENSE, name "Taxes", subtype `TAXES`) created by `createLedger` next to Fees and Taxes (rename that one to "Fees").

- [ ] Tests: with a locked period and `redateIfLocked`, the replacement is dated at the first open local day and posts; without the flag it still fails with `PeriodLockedError`; a non-UUID `operationId` or `accountId` is a `ValidationError` for every use case; a new ledger has both Fees and Taxes accounts; an existing seed test is updated, not weakened.

---

## Part E: tRPC API

### Task E1: Composition root, context, procedures, error mapping

**Files:** create `server/api/{composition,trpc,errors}.ts`, tests; extend the architecture tests so `server/api/` may import `@trpc/*`, `@clerk/nextjs/server` and `@/server/*`, while `server/application` and `server/domain` still may not.

**Interfaces:**
- Produces: `getDeps(): UseCaseDeps` (module singleton: `createDb(process.env.DATABASE_URL)`, `createUnitOfWork(db, { assumeRole: "ohmygold_app" })`, real clock, `randomUUID`; throws a clear error when `DATABASE_URL` is missing); `createContext(opts: { userId: string | null; deps?: UseCaseDeps })`; `publicProcedure`, `protectedProcedure` (UNAUTHORIZED without `userId`, adds `ctx.actor = { userId }`); `toTrpcError(error: unknown): TRPCError` mapping `VALIDATION` and domain validation errors to BAD_REQUEST, `NOT_A_MEMBER`/`FORBIDDEN` to FORBIDDEN, `LEDGER_NOT_FOUND`/`OPERATION_NOT_FOUND`/`ACCOUNT_NOT_FOUND` to NOT_FOUND, `IDEMPOTENCY_CONFLICT`/`CONCURRENCY` to CONFLICT, other `DomainError` to UNPROCESSABLE_CONTENT, everything else to INTERNAL_SERVER_ERROR with a generic message (the original is logged, never returned). A middleware applies `toTrpcError` to every procedure.

- [ ] Tests: each mapping; an unexpected error does not leak its message; no `userId` is UNAUTHORIZED; `getDeps` without `DATABASE_URL` fails with a clear message.

### Task E2: Routers

**Files:** create `server/api/routers/{ledger,account,rate,operation,report,settings,audit}.ts`, `server/api/root.ts` and a `*.db.test.ts` per router using `createCaller` on the embedded database with an injected `userId`.

**Interfaces:** `appRouter` with `ledger.{list, overview, systemCurrencies, create, archive, lockPeriod, reopenPeriod}` (`systemCurrencies` returns the domain `SYSTEM_CURRENCIES` constant, no ledger needed), `account.{list, create, close, reopen}`, `rate.{list, add}`, `operation.{post, reverse, correct, journal, assert}`, `report.{balances, netWorth, incomeExpense, cashFlow, statement, bridge}`, `settings.setDisplayCurrency`, `audit.integrityCheck`; `type AppRouter`. Inputs are Zod schemas in the router file (ids `z.uuid()`, dates as ISO strings or `YYYY-MM-DD`); outputs are the use-case DTOs; no `Decimal` or `Date` crosses the boundary.

- [ ] Tests per router (DB tier): happy path; a non-member is FORBIDDEN on every procedure; a VIEWER is FORBIDDEN on writes and allowed on reads and `settings.setDisplayCurrency`; the same `idempotencyKey` twice returns `replayed: true`; a different payload under the same key is CONFLICT; `report.netWorth` on a ledger with a stale rate returns `complete: false`; an end-to-end scenario through the caller (create ledger, accounts, rate, income, sale, reversal, net worth, bridge, integrity check) is clean.

### Task E3: Next wiring

**Files:** create `app/api/trpc/[trpc]/route.ts` (fetch adapter, `createContext` from Clerk `auth()`), `proxy.ts` (Clerk middleware protecting everything except sign-in, sign-up and the tRPC route's own auth), `lib/trpc/{client,provider}.tsx`, update `app/layout.tsx` (`ClerkProvider`, `TRPCProvider`); sign-in and sign-up pages if Clerk's hosted routes are not used.

- [ ] Read `node_modules/next/dist/docs/` (proxy, route handlers, `cacheComponents`) and `.claude/skills/clerk*` first; record what differs from the training data.
- [ ] Test the handler with a mocked `auth()` (Vitest): an unauthenticated POST is 401-shaped, an authenticated one reaches the router.
- [ ] Verify `npx tsc --noEmit`, `npx eslint server app` and `next build`. Clerk keys are not available to the agent: if the build needs them, record that as the one manual step (set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `DATABASE_URL`) and verify the build with the documented keyless or dummy-key mode of Clerk. Do not read any `.env*` file.
- [ ] Commit `feat(api): serve the tRPC router behind Clerk`.

---

## Final review and finish

- [ ] Whole-branch review on the most capable model, then one fix pass (executing-plans).
- [ ] Update `server/db/README.md` with the API and read-side notes.

## Carried forward (not in this plan)

UI (5), Excel (6). Still open and consciously not done: M5 (per-currency netting in a DB trigger), foreign-currency LIABILITY lots, SQL aggregation for very large ledgers, rate fetch from an API, shared-ledger member management, the RLS trust model, and a real Postgres 18 run of the tier-2 concurrency tests before the first deploy.
