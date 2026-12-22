# OhMyGold Domain Core (Plan 1 of 5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure, framework-free accounting core of OhMyGold: exact money, rate lookup, posting rules for every MVP operation, FIFO cost lots with realized FX, reversal, audit hash chain and an in-memory integrity checker, all test-first.

**Architecture:** Hexagonal-lite; this plan builds only the `domain` layer under `server/domain/`. It imports no framework (no Next, React, Prisma, tRPC, Clerk). Every function is pure: state goes in, a planned result comes out, and later plans persist it. Money is `decimal.js` end to end; `number` is rejected at the boundary.

**Tech Stack:** TypeScript (strict), Vitest, decimal.js, `node:crypto` (SHA-256 only).

**Spec:** [docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md](../specs/2026-12-22-ohmygold-ledger-design.md) (approved 2026-12-22). Executors read it alongside this plan; sections are cited as `§n` and rules as `Rn`.

## Plan series (scope check)

The spec spans several independent subsystems, so it is split into five plans, each producing working, tested software:

1. **This plan:** domain core (pure TS).
2. Persistence: Prisma 7/8 version alignment, Postgres schema, immutability triggers, roles, RLS, repositories, use cases (idempotency R15, locking R16, audit R14, `CorrectOperation`, duplicate warning R11), Clerk, ledger creation, DB integrity check. **Reads `node_modules/next/dist/docs/` and the Prisma 8 docs first.**
3. Reports and net worth bridge (R10, R18, R19) and tRPC routers.
4. UI: wrapper components over HeroUI, pages (spec §11 conventions).
5. Excel import/export and Templates (spec §12, phase P1.1).

This plan touches neither Next.js nor Prisma.

> **Update (2026-12-22):** the series was renumbered when Plan 2 was written (per-account lots amendment + database foundation, then repositories/use cases). See `2026-12-22-ohmygold-per-account-lots-and-schema.md` for the current list. The ledger-wide lot guards in this plan (`PostingContext.balances`, `assertCanSpend`) are removed there.

## Global Constraints

- Money is `decimal.js` in code and (later) `numeric(38,18)` in the database. **Never `number`, anywhere.**
- Debits positive, credits negative. Rounding is **half-even** at the currency `scale`.
- Strict TDD: failing test first, run it, minimal implementation, run it, commit.
- Domain code (`server/domain/**`) imports nothing from `next`, `react`, `@prisma`, `@trpc`, `@clerk`, `@heroui` (enforced by Task 1's architecture test).
- Code, comments, identifiers and error messages are in English.
- Commits are conventional (`feat(domain): ...`). **No `Co-Authored-By` or AI attribution lines** (the user's global rule overrides any default).
- Pre-commit runs `npm test`; never bypass it with `--no-verify`.
- Each domain error extends `DomainError` and has a stable string `code`.
- Path alias `@/*` maps to the repo root (existing `tsconfig.json`); imports inside the domain use `@/server/domain/...`.

## Decisions this plan makes (the spec leaves them open; flag them in review)

- **R1 clarified:** native amounts must net to zero per **non-functional** currency; the functional currency is closed by the functional-sum rule. (Required by the spec's own worked example: the Realized FX Gain line is functional-only.)
- **`Lot.costRemainingFunctional`** is an added derived field. Without it, partial consumption rounding can leave a cent behind and break the R20 invariant. Plan 2's schema must carry it.
- **Rate lookup:** direct pairs come from the table; the inverse of a stored pair is allowed and flagged `DERIVED`; triangulation is never done (the caller supplies a `USER_OVERRIDE` with a reason). The identity rate (posting currency = functional) is `rate 1`, source `IDENTITY`, origin `TABLE`.
- **Implied rates:** a rate computed from executed amounts or lot cost is origin `DERIVED`, source `EXECUTED` or `LOT_COST`.
- **Same-currency transfer** values both legs at the FIFO carrying cost of the quantity (peeked, not consumed; any fee is consumed first). No rate is needed and nothing is realized.
- **Conversion** always posts the four FX Clearing/asset legs, even when one leg is the functional currency. Executed value `V` = the functional-currency leg when one exists, else `executedFunctional` if given, else spot value of the out leg.
- **Lots reversal:** reversing an operation whose created lots were already partly consumed by a later operation is rejected (`LotInUseError`); the user reverses the later operation first.

## Review Focus

Inputs the spec implies but does not spell out; each has a test in the named task.

1. Disposing of more of a currency than the lots hold (negative lots) → rejected, never goes negative. Tasks 6 and 8.
2. Reversing an operation whose lots a later operation already consumed → rejected with a clear reason. Task 11.
3. An amount with more decimals than the currency scale (e.g. `10.001 ARS`) → rejected, never silently rounded. Tasks 2 and 7.
4. An instant close to local midnight (`2026-03-01T02:30:00Z` is 28 Feb in Buenos Aires) → correct `effectiveDate`. Task 3.
5. Superseded or tied rate rows, and a rate dated after the operation → the lookup never uses them. Task 4.

---

### Task 1: Tooling, architecture guard, first commits

**Files:**
- Modify: `package.json` (scripts `test`, `test:watch`; dependency `decimal.js`; devDependency `vitest`)
- Create: `vitest.config.ts`, `server/domain/errors.ts`, `server/domain/errors.test.ts`, `server/domain/architecture.test.ts`

**Interfaces:**
- Produces: `class DomainError extends Error { readonly code: string; constructor(code: string, message: string) }` (its `name` is the subclass name); `npm test` runs Vitest over `server/**/*.test.ts` with `@` aliased to the repo root.

- [ ] **Step 1:** `npm install decimal.js` and `npm install -D vitest`. Add scripts `"test": "vitest run"` and `"test:watch": "vitest"`. Create `vitest.config.ts` (environment `node`, `include: ['server/**/*.test.ts']`, `resolve.alias` `@` → repo root).
- [ ] **Step 2: Write the failing tests.**

```ts
// errors.test.ts
const e = new (class FooError extends DomainError {})('FOO', 'bad');
expect(e).toBeInstanceOf(Error); expect(e.code).toBe('FOO'); expect(e.name).toBe('FooError');
// architecture.test.ts: read every server/domain/**/*.ts (excluding this file) and assert
// no import specifier matches /^(next|react|@prisma|@trpc|@clerk|@heroui)(\/|$)/ ; also no "from 'server/..." outside server/domain.
```

- [ ] **Step 3:** `npm test` → FAIL (`errors` module missing).
- [ ] **Step 4:** Implement `DomainError` in `server/domain/errors.ts`.
- [ ] **Step 5:** `npm test`, `npm run lint`, `npx tsc --noEmit` → all pass.
- [ ] **Step 6: Commit the scaffold.** Stage only: `.gitignore AGENTS.md README.md app docs eslint.config.mjs next.config.ts package.json package-lock.json prisma.config.ts public tsconfig.json vitest.config.ts server .husky/pre-commit`. **Do not stage** `.agents/ .atl/ .claude/ .cursor/ .devin/` (assistant tooling; the user decides whether to ignore or commit it). `git commit -m "chore: scaffold project with vitest and domain error base"`. The hook runs `npm test` and must pass.

---

### Task 2: Decimal, rounding and Money (R7)

**Files:**
- Create: `server/domain/money/decimal.ts`, `server/domain/money/money.ts`
- Test: `server/domain/money/decimal.test.ts`, `server/domain/money/money.test.ts`

**Interfaces:**
- Produces:
  - `decimal.ts`: `type DecimalInput = string | Decimal`; `Decimal` (a `decimal.js` clone: precision 60, rounding `ROUND_HALF_EVEN`); `d(value: DecimalInput): Decimal` (throws `TypeError` for `number`); `roundHalfEven(value: Decimal, scale: number): Decimal`.
  - `money.ts`: `interface Currency { readonly code: string; readonly kind: 'FIAT' | 'CRYPTO'; readonly scale: number }`; `class Money` with `static of(amount: DecimalInput, currency: Currency): Money` (throws `AmountPrecisionError` `AMOUNT_PRECISION` beyond scale), `static rounded(value: DecimalInput, currency: Currency): Money` (half-even), readonly `amount: Decimal`, `currency: Currency`, `plus/minus(o: Money): Money` (throw `CurrencyMismatchError` `CURRENCY_MISMATCH`), `negate()`, `isZero()`, `isPositive()`, `equals(o: Money): boolean`.

- [ ] **Step 1: Write the failing tests.**

```ts
expect(d('0.1').plus(d('0.2')).equals(d('0.3'))).toBe(true);
expect(() => d(0.1 as unknown as string)).toThrow(TypeError);
// roundHalfEven(value, scale) -> string
['2.345',2,'2.34'], ['2.355',2,'2.36'], ['-2.345',2,'-2.34'], ['0.5',0,'0'], ['1.5',0,'2']
expect(() => Money.of('10.001', ARS)).toThrow(AmountPrecisionError);   // ARS scale 2
expect(Money.of('10.00', ARS).amount.toString()).toBe('10');
expect(Money.rounded('10.005', ARS).amount.toString()).toBe('10');
expect(() => Money.of('1', ARS).plus(Money.of('1', USD))).toThrow(CurrencyMismatchError);
expect(Money.of('5', ARS).negate().plus(Money.of('5', ARS)).isZero()).toBe(true);
```

- [ ] **Step 2:** `npm test -- server/domain/money` → FAIL.
- [ ] **Step 3:** Implement both files. Errors extend `DomainError`.
- [ ] **Step 4:** `npm test -- server/domain/money` → PASS.
- [ ] **Step 5:** `git add server/domain/money && git commit -m "feat(domain): add exact decimal money with half-even rounding"`

---

### Task 3: Local dates and posting guards (R9, R12, R13, R17)

**Files:**
- Create: `server/domain/time/local-date.ts`, `server/domain/guards/postable.ts`
- Test: `server/domain/time/local-date.test.ts`, `server/domain/guards/postable.test.ts`

**Interfaces:**
- Produces:
  - `toLocalDate(instant: Date, timezone: string): string` (`YYYY-MM-DD` via `Intl.DateTimeFormat`; invalid IANA zone throws `InvalidTimezoneError`).
  - `defaultReversalDate(now: Date, timezone: string): string` (= local date of `now`; R12).
  - `assertPostable(input: { effectiveAt: Date; timezone: string; ledgerStatus: 'ACTIVE' | 'ARCHIVED'; lockedThrough?: string; accounts: readonly { id: string; status: 'OPEN' | 'CLOSED'; openedAt: string }[]; isReversalMirror: boolean }): { effectiveDate: string }`. Errors: `LedgerArchivedError`, `PeriodLockedError` (date **on or before** `lockedThrough`), `AccountClosedError` (applies to mirrors too, R9), `BeforeAccountOpenError` (mirrors exempt, R13).

- [ ] **Step 1: Write the failing tests.**

```ts
const BA = 'America/Argentina/Buenos_Aires';
expect(toLocalDate(new Date('2026-03-01T02:30:00Z'), BA)).toBe('2026-02-28');
expect(toLocalDate(new Date('2026-03-01T03:00:00Z'), BA)).toBe('2026-03-01');
expect(() => toLocalDate(new Date(), 'Mars/Olympus')).toThrow(InvalidTimezoneError);
// assertPostable: lockedThrough '2026-01-31' rejects effectiveDate '2026-01-31' and accepts '2026-02-01';
// closed account rejects (even isReversalMirror: true); openedAt after effectiveDate rejects,
// but accepts when isReversalMirror; ARCHIVED ledger rejects; success returns { effectiveDate }.
```

- [ ] **Step 2:** `npm test -- server/domain/time server/domain/guards` → FAIL.
- [ ] **Step 3:** Implement. Lexicographic comparison of `YYYY-MM-DD` strings is the date comparison.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/time server/domain/guards && git commit -m "feat(domain): add local-date derivation and posting guards"`

---

### Task 4: Exchange-rate lookup and override (R5)

**Files:**
- Create: `server/domain/rates/rates.ts`
- Test: `server/domain/rates/rates.test.ts`

**Interfaces:**
- Consumes: `Decimal`, `d`, `roundHalfEven` (Task 2).
- Produces:

```ts
type RateOrigin = 'TABLE' | 'USER_OVERRIDE' | 'DERIVED';
interface ExchangeRate { id: string; base: string; quote: string; rate: Decimal; effectiveAt: Date;
  source: string; sourceType: 'MANUAL' | 'IMPORTED' | 'API'; supersedesId?: string; createdAt: Date }
interface RateSnapshot { rate: Decimal; source: string; rateId?: string; effectiveAt: Date; origin: RateOrigin }
interface RateQuery { base: string; quote: string; at: Date; source: string; maxAgeMs: number }
function lookupRate(rates: readonly ExchangeRate[], q: RateQuery): RateSnapshot   // rate = quote units per 1 base
function overrideRate(input: { rate: DecimalInput; at: Date; source: string; reason: string }): RateSnapshot  // origin USER_OVERRIDE
function identityRate(at: Date): RateSnapshot
```
  Errors: `RateNotFoundError` `RATE_NOT_FOUND`, `StaleRateError` `RATE_STALE`, `InvalidRateError` `RATE_INVALID` (rate ≤ 0, or empty override `reason`).

- [ ] **Step 1: Write the failing tests** (pair USD→ARS, source `MEP`, `maxAgeMs` 7 days):

```ts
// picks the latest effectiveAt <= q.at          // rows at t1<t2<=at -> t2
// ignores a row dated after q.at                // future rate is never used
// ignores rows of another source
// a row superseded by another row is excluded (A.id is some row's supersedesId), even if A is newer by effectiveAt
// two rows with equal effectiveAt -> the one with the later createdAt wins
// newest usable row older than maxAgeMs -> StaleRateError ; no row -> RateNotFoundError
// only the inverse pair stored (ARS->USD 0.001) -> rate d('1000'), origin 'DERIVED', 18 dp half-even
// direct row -> origin 'TABLE' with rateId; overrideRate({reason:''}) -> InvalidRateError
// base === quote -> identityRate (rate 1, source 'IDENTITY')
```

- [ ] **Step 2:** `npm test -- server/domain/rates` → FAIL.
- [ ] **Step 3:** Implement. Filter by (pair, source, `effectiveAt <= at`, not superseded) then sort by (`effectiveAt`, `createdAt`) descending.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/rates && git commit -m "feat(domain): add exchange-rate lookup with explicit overrides"`

---

### Task 5: Posting valuation and entry balancing (R1, R3, R4)

**Files:**
- Create: `server/domain/ledger/types.ts`, `server/domain/ledger/valuation.ts`, `server/domain/ledger/balance-entry.ts`, `server/domain/testing/fixtures.ts`
- Test: `server/domain/ledger/valuation.test.ts`, `server/domain/ledger/balance-entry.test.ts`

**Interfaces:**
- Consumes: `Money`, `Currency`, `roundHalfEven`, `RateSnapshot`.
- Produces (`types.ts`):

```ts
type AccountKind = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
interface Account { id: string; ledgerId: string; kind: AccountKind; name: string; currency?: string /* code; required for ASSET/LIABILITY */;
  status: 'OPEN' | 'CLOSED'; openedAt: string /* YYYY-MM-DD */; isSystem: boolean }
interface PlannedPosting { accountId: string; currency: Currency; amount: Decimal /* signed */; functionalAmount: Decimal /* signed */; rate: RateSnapshot }
interface PostedPosting extends PlannedPosting { id: string }
interface PostedEntry { id: string; ledgerId: string; operationId: string; seq: number; effectiveAt: Date;
  kind: 'POSTING' | 'REVERSAL'; reversesEntryId?: string; postings: PostedPosting[] }
```
  (`valuation.ts`) `valuePosting(input: { accountId: string; amount: Money /* signed */; functional: Currency; rate: RateSnapshot }): PlannedPosting` — `functionalAmount = roundHalfEven(amount × rate, functional.scale)`; same-currency requires `rate` = 1 (else `InvalidRateError`).
  (`balance-entry.ts`) `balanceEntry(postings: readonly PlannedPosting[], opts: { functional: Currency; roundingAccountId: string; accounts: ReadonlyMap<string, Account> }): PlannedPosting[]`. Errors: `UnbalancedEntryError` `ENTRY_UNBALANCED`, `CurrencyNettingError` `CURRENCY_NOT_NETTED`, `AccountCurrencyMismatchError` `ACCOUNT_CURRENCY_MISMATCH`.
  (`testing/fixtures.ts`) `ARS` (FIAT, scale 2, functional in tests), `USD` (2), `USDC` (6), `BTC` (8); `makeAccounts(): Map<string, Account>` containing one account per role used in later tasks (ids: `bank-ars`, `bank-usdc`, `bank-usd`, `wallet-usdc-2`, `income-salary`, `expense-food`, `expense-fees`, `expense-taxes`, and the system accounts `sys-opening`, `sys-fx-gain`, `sys-fx-loss`, `sys-rounding`, `sys-unreconciled`, `sys-fxclr-usdc`, `sys-fxclr-usd`, `sys-fxclr-ars`); `at(iso: string): Date`.

- [ ] **Step 1: Write the failing tests.**

```ts
// valuation: 1000 USDC @ 1200 (ARS functional) -> functionalAmount 1200000 ; 998 USD @ 1252.505010020040080160 -> '1250000'
// 0.005 ARS-equivalent rounds half-even; ARS posting with rate !=1 -> InvalidRateError
// balanceEntry:
//  - already balanced input is returned unchanged
//  - 2 postings with functional residue +0.01 -> a sys-rounding posting of -0.01 is appended and the result sums to 0
//  - residue 0.05 with 2 postings -> UnbalancedEntryError (limit = postings * minor unit)
//  - +100 USDC / -99 USDC on non-functional currency -> CurrencyNettingError
//  - an ASSET account (bank-ars) given a USD posting -> AccountCurrencyMismatchError
//  - an INCOME account accepts a USDC posting (R3)
```

- [ ] **Step 2:** `npm test -- server/domain/ledger` → FAIL.
- [ ] **Step 3:** Implement. Rounding residue goes to `roundingAccountId` as a functional-currency posting with `identityRate`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/ledger server/domain/testing && git commit -m "feat(domain): add posting valuation and entry balancing"`

---

### Task 6: FIFO cost lots (R20, R21 mechanics)

**Files:**
- Create: `server/domain/lots/lots.ts`
- Test: `server/domain/lots/lots.test.ts`

**Interfaces:**
- Consumes: `Decimal`, `roundHalfEven`, `Currency`.
- Produces:

```ts
interface Lot { id: string; currency: string; acquiredAt: Date; qtyInitial: Decimal; qtyRemaining: Decimal;
  unitCostFunctional: Decimal /* informational, 18 dp */; costRemainingFunctional: Decimal; sourcePostingRef: string; voided: boolean }
function newLot(i: { id: string; currency: string; acquiredAt: Date; qty: Decimal; costFunctional: Decimal; sourcePostingRef: string }): Lot
interface LotConsumption { lotId: string; qty: Decimal; costFunctional: Decimal }
function consumeFifo(lots: readonly Lot[], currency: string, qty: Decimal, functional: Currency):
  { consumptions: LotConsumption[]; totalCost: Decimal; lots: Lot[] }
function peekFifoCost(lots: readonly Lot[], currency: string, qty: Decimal, functional: Currency): Decimal
function restoreConsumptions(lots: readonly Lot[], consumptions: readonly LotConsumption[]): Lot[]
```
  Errors: `InsufficientLotsError` `LOTS_INSUFFICIENT`, `InvalidQuantityError` `QTY_INVALID` (≤ 0). Order is `acquiredAt` then `id`; voided lots and other currencies are skipped. A **full** consumption of a lot takes exactly `costRemainingFunctional`; a partial one takes `roundHalfEven(qty × costRemaining / qtyRemaining, functional.scale)`.

- [ ] **Step 1: Write the failing tests** (functional ARS):

```ts
// lots A(100 USDC, cost 120000.00, t1) and B(50 USDC, cost 62500.00, t2)
// consumeFifo(120 USDC) -> consumptions [{A,100,120000.00},{B,20,25000.00}], totalCost 145000.00, B.qtyRemaining 30, B.costRemaining 37500.00
// consume 3 of a lot (3 units, cost 10.00): 1 unit -> 3.33, then the remaining 2 -> 6.67 (sum stays exactly 10.00)
// consumeFifo(151 USDC) -> InsufficientLotsError (Review Focus 1), lots untouched
// qty 0 or negative -> InvalidQuantityError ; voided lot skipped
// peekFifoCost returns the same totalCost and does not change lots
// restoreConsumptions(consumeFifo(...).lots, consumptions) equals the original lots (qty and cost)
```

- [ ] **Step 2:** `npm test -- server/domain/lots` → FAIL.
- [ ] **Step 3:** Implement as pure functions returning new arrays/objects.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/lots && git commit -m "feat(domain): add FIFO cost lots with exact cost tracking"`

---

### Task 7: Rules context, opening balance and income (R7, R21, R22)

**Files:**
- Create: `server/domain/rules/types.ts`, `server/domain/rules/opening-balance.ts`, `server/domain/rules/income.ts`
- Test: `server/domain/rules/opening-balance.test.ts`, `server/domain/rules/income.test.ts`

**Interfaces:**
- Consumes: Tasks 2 to 6.
- Produces (`types.ts`):

```ts
const RULE_VERSION = 1;
interface SystemAccounts { openingBalances: string; realizedFxGain: string; realizedFxLoss: string; rounding: string;
  unreconciledDifference: string; fees: string; fxClearing(currencyCode: string): string }
interface PostingContext { functional: Currency; accounts: ReadonlyMap<string, Account>; system: SystemAccounts;
  lots: readonly Lot[]; resolveRate(q: { base: string; quote: string }): RateSnapshot /* throws RateNotFoundError | StaleRateError */;
  newId(): string; effectiveAt: Date }
interface PlannedEntry { postings: PlannedPosting[]; lotsCreated: Lot[]; consumptions: LotConsumption[]; lotsAfter: Lot[] }
class InvalidOperationError extends DomainError  // code 'OPERATION_INVALID'
```
  `planOpeningBalance(ctx: PostingContext, p: { accountId: string; amount: Money; cost?: { kind: 'EXPLICIT'; functional: Money } | { kind: 'ASSUMED_AT_MARKET' } }): PlannedEntry`
  `planIncome(ctx: PostingContext, p: { assetAccountId: string; incomeLines: { accountId: string; amount: Money }[]; deductionLines?: { accountId: string; amount: Money }[] }): PlannedEntry`
  Both end with `balanceEntry`. Amounts are positive user input (`InvalidOperationError` otherwise); direction comes from the rule.

  Rules: **Opening balance** (ASSET): Dr asset, Cr `openingBalances` in the same currency, same functional value; a non-functional asset **requires** `cost` (else `InvalidOperationError`, R21): `EXPLICIT` → that functional value, `ASSUMED_AT_MARKET` → spot via `resolveRate`; it creates one lot. LIABILITY: mirrored (Cr liability, Dr opening), no lot. **Income:** all lines in the asset's currency; asset debited the net (income − deductions, must be > 0); income credited, deductions debited as expense, all at the same spot snapshot; a non-functional asset gets a lot at the spot functional value of the net (R22).

- [ ] **Step 1: Write the failing tests.**

```ts
// opening: 1000 USDC with EXPLICIT cost 1,200,000.00 ARS -> Dr bank-usdc 1000/1200000, Cr sys-opening -1000/-1200000, one lot unit cost 1200
// opening: USDC without cost -> InvalidOperationError ; ASSUMED_AT_MARKET with USDC->ARS rate 1250 -> functional 1,250,000.00
// opening: 5000 ARS -> no lot, no rate lookup ; amount '10.001' ARS -> AmountPrecisionError (Review Focus 3)
// income: 1000 USDC salary at rate 1200, one income line -> Dr bank-usdc +1000/+1200000, Cr income-salary -1000/-1200000, lot created (cost 1200000)
// income with deduction 100 USDC to expense-taxes: Dr bank-usdc 900, Dr expense-taxes 100, Cr income-salary 1000 ; lot qty 900
// income lines in another currency than the asset -> CurrencyNettingError ; zero or negative amount -> InvalidOperationError
// income into bank-ars (functional): no lot, no rate lookup, functionalAmount === amount
```

- [ ] **Step 2:** `npm test -- server/domain/rules` → FAIL.
- [ ] **Step 3:** Implement `types.ts` first, then the two rule files.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/rules && git commit -m "feat(domain): add opening balance and income posting rules"`

---

### Task 8: Expense and transfer (R6, R20, R22)

**Files:**
- Create: `server/domain/rules/expense.ts`, `server/domain/rules/transfer.ts`, `server/domain/rules/disposal.ts` (shared helper)
- Test: `server/domain/rules/expense.test.ts`, `server/domain/rules/transfer.test.ts`

**Interfaces:**
- Consumes: Task 7 `PostingContext`, `PlannedEntry`; Task 6 lots.
- Produces:
  `disposeAtCost(ctx: PostingContext, lots: readonly Lot[], assetAccountId: string, qty: Money, spotFunctional: Decimal): { creditPosting: PlannedPosting; fxPosting?: PlannedPosting; consumptions: LotConsumption[]; lots: Lot[] }` (credit the asset at carrying cost; fx = cost − spot: gain → credit `realizedFxGain`, loss → debit `realizedFxLoss`; omitted when zero).
  `planExpense(ctx, p: { assetAccountId: string; lines: { accountId: string; amount: Money }[] }): PlannedEntry`
  `planTransfer(ctx, p: { fromAccountId: string; toAccountId: string; amount: Money; fee?: { amount: Money; expenseAccountId: string } }): PlannedEntry`

  Rules: expense lines are debited at the spot value of the asset currency (one snapshot per entry), in the asset's currency; the asset is credited at carrying cost; a functional asset has cost = amount, no FX, no rate lookup. **Transfer:** same currency, different accounts (R6; `InvalidOperationError`); both legs valued at the peeked FIFO cost (fee consumed first); touches no lots beyond the fee, no INCOME/EXPENSE except the fee line.

- [ ] **Step 1: Write the failing tests.**

```ts
// lot A: 1000 USDC cost 1,200,000.00 ; rate USDC->ARS at spend = 1250
// expense 100 USDC on expense-food: Dr expense-food +100/+125000.00 ; Cr bank-usdc -100/-120000.00 ; Cr sys-fx-gain -5000.00 ; consumes 100 from A
// same with spend rate 1100: Dr expense 110000.00, Cr asset -120000.00, Dr sys-fx-loss +10000.00
// rate equals cost (1200): no fx posting emitted at all
// expense from bank-ars: functionalAmount === amount, no fx, resolveRate never called
// two split lines (60 + 40 USDC) credit the asset once for 100
// expense of 1001 USDC when lots hold 1000 -> InsufficientLotsError (Review Focus 1)
// transfer 100 USDC bank-usdc -> wallet-usdc-2: Dr wallet +100/+120000.00 , Cr bank -100/-120000.00, lots unchanged, no resolveRate call
// transfer with fee 1 USDC: fee consumed first, transferred 100 valued from the next lots; fee line Dr expense-fees
// transfer to the same account -> InvalidOperationError ; different currencies -> InvalidOperationError
// transfer touching an income/expense account as from or to -> InvalidOperationError (R6)
```

- [ ] **Step 2:** `npm test -- server/domain/rules` → new tests FAIL.
- [ ] **Step 3:** Implement `disposal.ts` first, then expense and transfer on top of it.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/rules && git commit -m "feat(domain): add expense and transfer rules with carrying-cost disposal"`

---

### Task 9: Conversion with realized FX (R1, R20, worked example §8)

**Files:**
- Create: `server/domain/rules/conversion.ts`
- Test: `server/domain/rules/conversion.test.ts`

**Interfaces:**
- Consumes: Task 8 `disposeAtCost`; Task 7 types.
- Produces: `planConversion(ctx: PostingContext, p: { fromAccountId: string; toAccountId: string; from: Money; to: Money; executedFunctional?: Money; fee?: { amount: Money; expenseAccountId: string } }): PlannedEntry`

  Layout (V = executed functional value, C = carrying cost of `from`; see "Decisions"): Cr asset(from) `−from` @ `−C`; Dr `fxClearing(from.currency)` `+from` @ `+V`; Dr asset(to) `+to` @ `+V` (creates a lot with cost V); Cr `fxClearing(to.currency)` `−to` @ `−V`; plus one fx posting of `C − V` (credit → gain, debit → loss; omitted if zero). Optional fee is an extra disposal from the `from` account after the principal. Rate snapshots: the asset(from) leg is `DERIVED`/`LOT_COST`, the legs in the `to` currency are `DERIVED`/`EXECUTED` (`rate = V / to` at 18 dp). `from.currency === to.currency` → `InvalidOperationError`.

- [ ] **Step 1: Write the failing tests** (the spec's worked example, ARS functional, lot of 1000 USDC cost 1,200,000.00):

```ts
// convert 1000 USDC -> 998 USD, executedFunctional 1,250,000.00:
//   postings: bank-usdc -1000/-1200000.00 ; sys-fxclr-usdc +1000/+1250000.00 ; bank-usd +998/+1250000.00 ; sys-fxclr-usd -998/-1250000.00 ; sys-fx-gain -50000.00
//   functional sum 0 ; USDC native sum 0 ; USD native sum 0 ; lot of 998 USD with cost 1250000.00 ; lot A fully consumed
//   a second convert (USD->USDC) later consumes the USD lot (round trip works)
// executedFunctional equal to cost -> no fx posting
// executedFunctional omitted, rate USDC->ARS 1250 -> V = 1,250,000.00 (spot of the out leg)
// ARS -> USDC (from is functional): C = from.amount, V = from.amount, no fx posting, no lots consumed, new USDC lot cost = from.amount
// USDC -> ARS (to is functional): V = to.amount (ARS received)
// converting 1001 USDC with only 1000 in lots -> InsufficientLotsError
// to the same currency -> InvalidOperationError
// after the conversion, remaining USDC qty 0 implies the USDC lots' costRemaining is exactly 0 (invariant R20)
```

- [ ] **Step 2:** `npm test -- server/domain/rules/conversion` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/rules && git commit -m "feat(domain): add conversion rule with realized FX"`

---

### Task 10: Balance adjustment (R23)

**Files:**
- Create: `server/domain/rules/adjustment.ts`
- Test: `server/domain/rules/adjustment.test.ts`

**Interfaces:**
- Produces: `planAdjustment(ctx: PostingContext, p: { accountId: string; direction: 'INCREASE' | 'DECREASE'; amount: Money; reason: string }): PlannedEntry` (ASSET accounts only; other kinds → `InvalidOperationError`; blank `reason` → `InvalidOperationError`).
  INCREASE: Dr asset / Cr `unreconciledDifference`, at spot value, creates a lot if non-functional. DECREASE: Cr asset at **carrying cost** (consumes lots) / Dr `unreconciledDifference` at the same cost, never realized FX.

- [ ] **Step 1: Write the failing tests.**

```ts
// INCREASE 10 USDC at rate 1200 -> Dr bank-usdc +10/+12000.00, Cr sys-unreconciled -10/-12000.00, lot created
// DECREASE 10 USDC with lot cost 1200/unit -> Cr bank-usdc -10/-12000.00, Dr sys-unreconciled +10/+12000.00 even when spot rate is 1300 (no fx posting)
// reason '  ' -> InvalidOperationError ; DECREASE beyond lots -> InsufficientLotsError ; accountId of an INCOME account -> InvalidOperationError
```

- [ ] **Step 2:** `npm test -- server/domain/rules/adjustment` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/rules && git commit -m "feat(domain): add balance adjustment rule"`

---

### Task 11: Reversal (R2, R9, R10, R12, R20)

**Files:**
- Create: `server/domain/reversal/reverse.ts`
- Test: `server/domain/reversal/reverse.test.ts`

**Interfaces:**
- Consumes: `PostedEntry`, `PlannedPosting` (Task 5); `Lot`, `LotConsumption`, `restoreConsumptions` (Task 6); `assertPostable`, `defaultReversalDate` (Task 3).
- Produces:

```ts
interface ReversalInput {
  original: PostedEntry;
  originalIsReversal: boolean;      // a reversal cannot itself be reversed
  alreadyReversed: boolean;         // a posting can be reversed once
  consumptionsByOriginal: readonly LotConsumption[];   // consumptions made by the original entry
  lotsCreatedByOriginal: readonly string[];            // lot ids created by it
  lots: readonly Lot[];
  now: Date; timezone: string;
  requestedEffectiveAt?: Date;      // explicit backdating, must pass assertPostable
  ledgerStatus: 'ACTIVE' | 'ARCHIVED'; lockedThrough?: string;
  accounts: ReadonlyMap<string, Account>;
}
interface ReversalPlan { mirror: PlannedPosting[]; effectiveAt: Date; effectiveDate: string; lotsAfter: Lot[]; lotsVoided: string[] }
function planReversal(i: ReversalInput): ReversalPlan
```
  Errors: `AlreadyReversedError` `ALREADY_REVERSED`, `CannotReverseReversalError` `REVERSAL_OF_REVERSAL`, `LotInUseError` `LOT_IN_USE`. The mirror negates `amount` and `functionalAmount` and copies the original `rate` snapshot; it never calls a rate lookup. Restores consumed lots; voids created lots only if `qtyRemaining === qtyInitial`.

- [ ] **Step 1: Write the failing tests** (reuse the Task 9 conversion as the original):

```ts
// mirror postings are exact negations with identical rate snapshots; original + mirror sum to 0 per account (R10)
// default effectiveDate = today in the ledger timezone (not the original date); requestedEffectiveAt inside a locked period -> PeriodLockedError
// reversing the conversion restores lot A (qty 1000, cost 1,200,000.00) and voids the USD lot
// partially consumed lot: original consumed 100 of lot A (1000) -> restore brings qtyRemaining back, cost exact
// alreadyReversed -> AlreadyReversedError ; originalIsReversal -> CannotReverseReversalError
// reversing the USDC salary after the USDC was converted away (lot already consumed) -> LotInUseError (Review Focus 2)
// mirror into a CLOSED account -> AccountClosedError ; ARCHIVED ledger -> LedgerArchivedError
```

- [ ] **Step 2:** `npm test -- server/domain/reversal` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/reversal && git commit -m "feat(domain): add reversal mirroring with lot restoration"`

---

### Task 12: Audit hash chain (§6 AuditLog)

**Files:**
- Create: `server/domain/audit/chain.ts`
- Test: `server/domain/audit/chain.test.ts`

**Interfaces:**
- Produces:

```ts
const GENESIS_HASH: string  // 64 zeros
function canonicalJson(value: unknown): string   // sorted keys, Decimal and bigint as strings, Date as ISO-8601 UTC, undefined omitted, no whitespace
function chainHash(prevHash: string, payload: unknown): string   // sha256 hex of prevHash + canonicalJson(payload)
interface AuditRow { seq: number; prevHash: string; hash: string; payload: unknown }
function verifyChain(rows: readonly AuditRow[]): { ok: true } | { ok: false; brokenAtSeq: number }
```

- [ ] **Step 1: Write the failing tests.**

```ts
expect(canonicalJson({ b: 1, a: [d('1.50'), new Date('2026-01-01T00:00:00Z')], c: undefined })).toBe('{"a":["1.5","2026-01-01T00:00:00.000Z"],"b":1}');
expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
// chainHash(GENESIS_HASH, {a:1}) equals a literal hex digest computed once from the documented concatenation (hard-code it)
// verifyChain: 3 valid rows -> ok ; tamper with row 2 payload -> { ok:false, brokenAtSeq: 2 } ; reorder rows or gap in seq -> not ok
```

- [ ] **Step 2:** `npm test -- server/domain/audit` → FAIL.
- [ ] **Step 3:** Implement with `node:crypto` `createHash('sha256')`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/audit && git commit -m "feat(domain): add canonical JSON and audit hash chain"`

---

### Task 13: Integrity checker (§9 integrity check)

**Files:**
- Create: `server/domain/integrity/balances.ts`, `server/domain/integrity/check.ts`
- Test: `server/domain/integrity/check.test.ts`

**Interfaces:**
- Consumes: `PostedEntry`, `Account`, `Lot`, `verifyChain`, `roundHalfEven`.
- Produces:

```ts
function computeBalances(entries: readonly PostedEntry[]): Map<string /*accountId*/, { native: Decimal; functional: Decimal }>
type IntegrityCode = 'ENTRY_NOT_BALANCED' | 'CURRENCY_NOT_NETTED' | 'RATE_MISMATCH' | 'ACCOUNT_CURRENCY_MISMATCH'
  | 'CROSS_LEDGER_REFERENCE' | 'REVERSAL_NOT_MIRROR' | 'SEQ_GAP' | 'CLOSED_ACCOUNT_NONZERO'
  | 'ASSERTION_MISMATCH' | 'CURRENCY_INVARIANT' | 'AUDIT_CHAIN_BROKEN';
interface IntegrityFinding { code: IntegrityCode; entryId?: string; accountId?: string; message: string }
interface IntegritySnapshot { ledgerId: string; functional: Currency; accounts: readonly Account[]; entries: readonly PostedEntry[];
  assertions: readonly { accountId: string; asOf: Date; nativeAmount: Decimal }[]; audit?: readonly AuditRow[] }
function checkIntegrity(s: IntegritySnapshot): IntegrityFinding[]   // empty array = clean
```
  Checks: each entry sums to 0 in `functionalAmount` and per non-functional currency; `functionalAmount` within one minor unit of `round(amount × rate)`; ASSET/LIABILITY posting currency equals account currency; no posting references an account of another ledger; each `REVERSAL` mirrors its `reversesEntryId` exactly; `seq` strictly consecutive from 1; CLOSED accounts have zero balance; balance assertions equal the derived native balance as of `asOf`; **R20 invariant**: per non-functional currency, if total native balance is 0 then total functional balance is 0; audit chain intact.

- [ ] **Step 1: Write the failing tests.** Build a clean snapshot with the Task 9 scenario, assert `checkIntegrity` returns `[]`, then, one test per code, mutate a single value and assert the finding's `code`:

```ts
// bump one functionalAmount by 1.00 -> ENTRY_NOT_BALANCED ; and by 0.01 on one line with rate unchanged -> RATE_MISMATCH is NOT raised (tolerance 1 minor unit), 0.05 -> RATE_MISMATCH
// change one native amount -> CURRENCY_NOT_NETTED ; post USD to bank-usdc -> ACCOUNT_CURRENCY_MISMATCH
// account.ledgerId = 'other' -> CROSS_LEDGER_REFERENCE ; alter one mirror amount -> REVERSAL_NOT_MIRROR
// seq 1,2,4 -> SEQ_GAP ; CLOSED account with balance -> CLOSED_ACCOUNT_NONZERO
// assertion off by 1 -> ASSERTION_MISMATCH ; native USDC 0 but functional 50000 -> CURRENCY_INVARIANT
// tampered audit row -> AUDIT_CHAIN_BROKEN
```

- [ ] **Step 2:** `npm test -- server/domain/integrity` → FAIL.
- [ ] **Step 3:** Implement `balances.ts` then `check.ts`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git add server/domain/integrity && git commit -m "feat(domain): add in-memory ledger integrity checker"`

---

### Task 14: Public API barrel and end-to-end scenario

**Files:**
- Create: `server/domain/index.ts`, `server/domain/scenario.test.ts`

**Interfaces:**
- Produces: `server/domain/index.ts` re-exporting the public surface: `Money`, `Currency`, `d`, `Decimal`, `lookupRate`, `overrideRate`, `balanceEntry`, `planOpeningBalance`, `planIncome`, `planExpense`, `planTransfer`, `planConversion`, `planAdjustment`, `planReversal`, `consumeFifo`, `restoreConsumptions`, `checkIntegrity`, `computeBalances`, `chainHash`, `verifyChain`, `canonicalJson`, `RULE_VERSION`, all error classes, and all types. Nothing else is public.

- [ ] **Step 1: Write the failing scenario test** (functional ARS; helper `apply(entry)` turns a `PlannedEntry` into a `PostedEntry` with the next `seq` and updates the lots from `lotsAfter`):

```ts
// 1. salary 1000 USDC @1200 (lot A)       2. convert 1000 USDC -> 998 USD, V 1,250,000.00 (gain 50,000.00)
// 3. expense 100 USD on expense-food @1300 (lot cost 1252.50.../unit) -> realized FX posted, USD qty 898
// 4. reverse step 3 -> USD qty 998 again   5. try to reverse step 1 -> LotInUseError (USDC lot consumed by step 2)
// 6. reverse step 2 first -> allowed only if step 3 is reversed (it is) ; then step 1 reversal succeeds
// After every step: checkIntegrity(snapshot) is [] ; computeBalances has bank-usdc native 0 and functional 0 after step 2
// After all reversals: every account native and functional balance is 0, lots all consumed/voided consistently
// Importing from '@/server/domain' (the barrel) only; the architecture test from Task 1 still passes
```

- [ ] **Step 2:** `npm test -- server/domain/scenario` → FAIL (barrel missing).
- [ ] **Step 3:** Create the barrel; fix anything the scenario exposes (each fix gets its own test in the owning task's file, then re-run that file).
- [ ] **Step 4:** `npm test` (all), `npm run lint`, `npx tsc --noEmit` → all pass.
- [ ] **Step 5:** `git add server/domain && git commit -m "feat(domain): expose the domain barrel and add end-to-end scenario"`

---

## Self-review (run by the author)

**Spec coverage.** R1 T5/T9 · R2 T11 (atomic `CorrectOperation` = Plan 2) · R3/R4 T5 · R5 T4 · R6 T8 · R7 T2/T7 · R9/R12/R13/R17 T3/T11 · R20 T6/T8/T9/T11/T13 · R21 T7 · R22 T7/T8 · R23 T10 · audit chain T12 · integrity check T13 (SQL form = Plan 2). Deferred by design: R8, R11, R14 to R16 (Plan 2); R10, R18, R19, net worth bridge (Plan 3); Excel (Plan 5); UI (Plan 4).

**Type consistency.** `PlannedPosting`, `PostedEntry`, `Lot`, `LotConsumption`, `RateSnapshot`, `PostingContext`, `PlannedEntry` are each defined once (Tasks 4 to 7) and reused verbatim; `disposeAtCost` (Task 8) is the only helper shared by Tasks 8 to 10.

**Open items for the user.** The decisions listed near the top are my calls and need a human accountant's confirmation (spec §15), notably the transfer valuation at carrying cost and `Lot.costRemainingFunctional`.
