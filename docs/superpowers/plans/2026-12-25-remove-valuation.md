# Remove Currency Valuation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A movement records only the amounts typed, each in its own currency; books balance and report per currency; leaving money below zero asks first; no rate, cost or converted value remains in code or database.

**Architecture:** The engine changes first, in two expand-and-contract moves: postings keep their old columns but carry neutral values (`functionalAmount = amount`, rate 1) while cost lots, rate lookups and exchange results disappear. Each page then moves to per-currency figures, and only when nothing reads the old fields are they removed from types and database.

**Tech Stack:** Next.js 16, React 19, tRPC 11, HeroUI v3 (through `components/ui`), Prisma 8 RC on Postgres, Vitest 4, exceljs, decimal.js.

**Spec:** `docs/superpowers/specs/2026-12-25-remove-valuation-design.md` (binding). Read the sections your task names before starting.

## Global Constraints

- Screen text in Spanish ("usted" form); code, tests and docs in English.
- HeroUI only through `components/ui`; never a native control where one exists.
- Strict TDD: the failing test comes first.
- Before writing a page or using a Next API, read the matching guide in `node_modules/next/dist/docs/`.
- Entry postings add to zero **in each currency separately**; no rounding residue (spec 4.1).
- Only incomes and expenses are money in or out. Conversions, transfers, opening balances and adjustments are not (spec 4.5).
- Below zero: only own money accounts (assets, not system accounts), only when the balance ends below zero **and** lower than it was; liabilities never ask (spec 4.3).
- Currencies are listed FIAT first, then CRYPTO; inside each, most movements first; ties and unused by code (spec 4.2).
- Never read any `.env*` file. Never run a migration against a real or development database without asking the owner; the embedded test database is fine. Never reset or drop a database. Do not stop the dev server on port 3000.
- Commit messages are conventional, with no AI attribution. Never `--no-verify`. Stage only the files of your task (never `git add -A` at the repository root: there are unrelated untracked files).
- Run npm and npx from PowerShell as `npm.cmd` and `npx.cmd`.

**Per-task check, before every commit:** `npm.cmd test` passes (the pre-commit hook runs it too) and `npx.cmd tsc --noEmit` reports nothing beyond the baseline recorded before Task 1. After deleting a route, errors that point only into `.next/` are stale generated types: run `npx.cmd next typegen`. Update every test your change breaks; never delete an assertion to make it pass unless the behaviour it checked is gone.

**Database tests:** `npm.cmd run test:db` uses a throwaway database. Check first that `Test-Path Env:TEST_DATABASE_URL` answers `False`. Run it in every task that says so.

**Unit test:** `npx.cmd vitest run <file>`. **UI test:** `npx.cmd vitest run --config vitest.ui.config.mts <file>`.

## Migration recipe

For Tasks 3, 5, 24 and 26. Read `server/db/README.md` and `.claude/skills/prisma-8/references/migrations.md` first. Planning is offline; give the CLI a placeholder URL so no command can reach a real database.

```powershell
$env:DATABASE_URL = 'postgresql://plan:plan@localhost:1/plan'
npm.cmd run db:emit
npx.cmd prisma migration plan --name <name>
# add the rawSql operations to the new migration.ts, then:
node server/db/migrations/app/<dir>/migration.ts
npx.cmd prisma migration ref set db <dir>
npm.cmd run test:db
Remove-Item Env:DATABASE_URL
```

- If `plan` answers `CLI.CONSENT_REQUIRED`, re-run it with the flags it names (`--delete`, `--allow`), **only** for what the task drops or removes. Anything else it names is a mistake in the contract.
- A replaced function loses its settings. Declare `ledger_check_entry_balanced` and `ledger_validate_posting` with `SECURITY DEFINER SET search_path = pg_catalog, public`.
- `migrations.db.test.ts` pins tables, triggers, RLS and grants: update it and the hardening matrix in `server/db/README.md`.
- Released migrations are never edited.

## Review Focus

1. A confirmed request resent after a lost reply: writes once, asks nothing (test in Task 6).
2. A correction whose net effect raises a balance, or lowers two accounts at once (Task 6).
3. A movement corrected or annulled in a later month lands back in its own month (Tasks 2, 15, 16); an annulment deliberately dated later cancels inside its own cash-flow column (16).
4. Smallest crypto units (`0.000000000000000001` ETH, `0.00000001` BTC) through a conversion, the database and the reports, unrounded (Tasks 5 and 16).
5. A book that no longer opens: switching books and creating one still work (Task 25).

## Phase map

One phase per page. A phase ends with a user check: the next one does not start until the owner has tried it.

| Phase | Page | Tasks |
| --- | --- | --- |
| 1 | Engine | 1–7 |
| 2 | Inicio | 8–10 |
| 3 | Nueva operación | 11 |
| 4 | Movimientos | 12 |
| 5 | Reportes | 13–17 |
| 6 | Cotizaciones y ajustes | 18–19 |
| 7 | Importar y exportar | 20–22 |
| 8 | Libro nuevo y limpieza | 23–27 |

**Half-working until their phase** (tell the owner at each check; none of it is released):

- From Task 4: Ingresos y gastos (until Task 15), Flujo de fondos (16) and Puente (13) add amounts of different currencies together, so their figures are wrong for books with more than one. Patrimonio reports foreign balances as unvalued (14).
- From Task 4: Movimientos (until Task 12) and the account statement (17) show a 30 USD expense also as 30 pesos; the Excel export and the import preview do the same (21).
- From Task 4: rate, cost and value fields still on screen are ignored (Inicio until Tasks 9–10; Nueva operación and Corregir until 11).
- From Task 6: a form not yet wired to the dialog shows the below-zero refusal as an error, with no way to confirm.

**Dev database:** at the end of Phase 1, and again after Tasks 24 and 26, ask the owner before `npm.cmd run db:migrate`. Until then the running app does not match the code. Books created earlier are unsupported (spec 5): the owner creates a new one.

---

## Phase 1: Engine

### Task 1: Currencies ordered by kind and use

**Files:**
- Create: `server/application/wallet/currency-order.ts`, `server/application/wallet/currency-order.test.ts`, `server/application/use-cases/get-ledger-overview.test.ts`
- Modify: `server/application/use-cases/get-ledger-overview.ts`, and any picker that re-sorts `ledger.currencies`

**Interfaces:**
- Produces: `movementsByCurrency(entries: readonly PostedEntry[]): Map<string, number>` — live movements (`liveEntries`) per currency code; a movement counts once for each currency it has.
- Produces: `orderByUse<T extends { code: string; kind: "FIAT" | "CRYPTO" }>(currencies: readonly T[], movements: ReadonlyMap<string, number>): T[]`
- `getLedgerOverview().currencies` is returned in that order, so every picker inherits it.

- [ ] **Step 1: Write the failing tests.** `orderByUse` with ARS, USD, EUR (FIAT), BTC, USDC (CRYPTO) and movements `{USDC: 9, USD: 5, BTC: 1}` gives `USD, ARS, EUR, USDC, BTC`. `movementsByCurrency`: a conversion counts 1 for each side; an annulled movement and its reversal count 0; a corrected one counts 1. Overview: after two USD expenses and one ARS expense, `currencies` starts `USD, ARS`.
- [ ] **Step 2: Run** the two files; expect failures (module missing, order by code).
- [ ] **Step 3: Implement.** The overview reads `tx.entries.all()` with its other reads.
- [ ] **Step 4: Run** the tests and the per-task check.
- [ ] **Step 5: Commit** `feat: list currencies by kind and use`

### Task 2: Nothing checks cost lots or rates, and a reversal takes the original's date

Lots are still written; nothing refuses a movement or reports a finding because of them or of a rate (spec 4.4).

Today `correctOperation` and `reverseOperation` date the reversal **now**, while a correction's replacement keeps the original date: a January expense of 100000 ARS corrected in February to 90000 shows 190000 in January and −100000 in February. Both now date the reversal like the home already does.

**Files:**
- Modify: `server/application/wallet/reversal-date.ts`, `context.ts`, `errors.ts`, `use-cases/{post-in-tx,reverse-in-tx,reverse-operation,correct-operation,record-wallet-movement,remove-wallet-movement,get-wallet-movements,run-integrity-check}.ts`, `server/domain/integrity/check.ts`, `lib/integrity/findings.ts`, `lib/forms/errors.ts`, `journal/components/ReverseDialog/components/ReverseForm/`, `components/RemoveDialog/components/RemoveForm/`
- Test: the matching `*.test.ts`, plus `post-operation.test.ts`, `JournalScreen` and `HomeScreen` UI tests, and db tests that expect the removed refusal or today's date on a reversal

**Interfaces:**
- Produces: `reversalDateFor(ledger: LedgerRecord, entry: PostedEntry): Date | undefined` — synchronous; `undefined` only when the entry's date is locked.
- `reverseInTx`: without `requestedEffectiveAt` the mirror is dated `reversalDateFor(ledger, entry)`, or now when that is `undefined`. This one default serves `correctInTx` and `reverseOperation`. The stored reversal payload keeps **only** the requested date (`effectiveAt: null` when defaulted), so a resent request matches.
- Annul dialog text: "…con la misma fecha que ella. Las dos quedan en Movimientos.", or "…con fecha de hoy porque la suya está bloqueada. …". The checkbox becomes "Elegir otra fecha".
- The home's `dateWarning(movement)` returns only `LOCKED_DATE`; `FOREIGN_DATE_LOST` goes, since a locked date is now the only way to lose one.
- Removes: `OutOfOrderLotActivityError`, `assertLotChronology`, `touchedLotKeys`, `lotKey`, `lotActivityOnce`; integrity codes `RATE_MISMATCH`, `LOT_BALANCE_MISMATCH`, `LOT_CONSUMPTION_MISMATCH`; `IntegritySnapshot.lots` and `.consumptions`.

- [ ] **Step 1: Write the failing tests.**
  - A USDC expense of `10` dated 03-10, then one of `10` dated 03-05 from the same account, both save. The integrity check reports nothing for a foreign balance with no lots.
  - Clock in February, expense of 100000 ARS dated 01-15: correcting it to 90000 dates the reversal and the replacement 01-15, so January nets 90000 and February nothing.
  - Same expense annulled from Movimientos: the reversal is dated 01-15, so January nets 0.
  - With January locked, both date the reversal today.
  - The defaulted annulment resent with the same key after the clock moves a day: replayed, no conflict.
  - UI: the annul dialog of an unlocked past movement says "con la misma fecha que ella"; a locked one says "con fecha de hoy".
- [ ] **Step 2: Run** them; expect `LOT_ACTIVITY_OUT_OF_ORDER`, `LOT_BALANCE_MISMATCH` and reversals dated today.
- [ ] **Step 3: Implement.** Remove what is listed above and the tests of the removed refusals and findings; change the expectations of tests that pinned today's date to a defaulted reversal.
- [ ] **Step 4: Per-task check and `npm.cmd run test:db`.**
- [ ] **Step 5: Commit** `fix: date a reversal like its original and stop checking cost lots`

### Task 3: The database accepts postings without a valuation

**Files:**
- Modify: `server/db/contract.prisma` (remove the check `posting_rate_positive`) and the generated contract files
- Create: a migration `unvalued_postings`
- Test: `server/db/entry-integrity.db.test.ts`, `server/db/migrations.db.test.ts`

**Interfaces:**
- Produces: `ledger_validate_posting()` keeps sealing, account currency match and the currency's amount scale; it no longer reads the ledger's functional currency nor checks `functionalAmount` or `rate`. The balance trigger is unchanged.

- [ ] **Step 1: Write the failing db test:** in a ledger whose functional currency has 2 decimals, a balanced pair of USDC postings of `0.123456` with `functionalAmount = amount` and rate 1 is accepted. Keep tests that refuse 7 decimals for a 6-decimal currency and a currency other than the account's. Delete tests of the removed checks.
- [ ] **Step 2: Run** `npm.cmd run test:db`; expect "functional amount 0.123456 has more than 2 decimals".
- [ ] **Step 3: Follow the Migration recipe.** The rawSql step is `CREATE OR REPLACE FUNCTION public.ledger_validate_posting()` with the body from the journal migration minus the functional part. The trigger stays.
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(db): accept postings without a valuation`

### Task 4: A movement records only its amounts

Spec 4.1. Mostly deletion, and one atomic step: the planners, their callers and the tests that asserted valuations change together.

**Files:**
- Delete: `server/domain/rules/disposal.ts`, `rules/consumption-refs.test.ts`, `server/domain/ledger/valuation.ts` and its test, the per-planner `rules/*.test.ts`
- Create: `server/domain/rules/rules.test.ts`
- Modify: `rules/{types,helpers,adjustment,conversion,expense,income,opening-balance,transfer}.ts`, `ledger/balance-entry.ts`, `reversal/reverse.ts`, `integrity/check.ts`, `server/domain/index.ts`, `server/application/{context,plan-operation,system-keys}.ts`, `use-cases/{post-in-tx,reverse-in-tx,record-wallet-movement,replay-workbook,close-account}.ts`, `wallet/consts.ts`, `testing/memory-store.ts`, `lib/integrity/findings.ts`
- Test: tests of those, `server/domain/scenario.test.ts`, `server/application/spanish.test.ts`, and use-case, API and db tests that assert lots, exchange results or functional values

**Interfaces:**
- `balanceEntry(postings: readonly PlannedPosting[], accounts: ReadonlyMap<string, Account>): PlannedPosting[]` — every currency nets to zero, else `CurrencyNettingError`; adds nothing. `UnbalancedEntryError` goes.
- `SystemAccounts { openingBalances; unreconciledDifference; fxClearing(code) }`; `PostingContext { currencies; accounts; system; effectiveAt }`; `PlannedEntry { postings }`.
- `planConversion(ctx, { fromAccountId, toAccountId, from, to })`, `planOpeningBalance(ctx, { accountId, amount })`; other planners keep their parameters.
- `planReversal` loses its lot inputs and outputs.
- Transitional, until Task 23: every planned posting has `functionalAmount = amount` and `identityRate(effectiveAt)`, built in one helper in `helpers.ts`.
- `SYSTEM_KEYS` and `SYSTEM_ACCOUNT_SPECS` lose the realized gain, realized loss and rounding accounts.
- Command and wallet schemas are unchanged: `cost`, `executedFunctional`, `rateOverrides` and `rate` are accepted and ignored.
- Integrity: `CURRENCY_NOT_NETTED` covers every currency; `ENTRY_NOT_BALANCED` goes.
- `closeAccount` needs a zero balance only: "la cuenta todavía tiene X CUR; vacíela antes de cerrarla".

- [ ] **Step 1: Write the failing tests** in `rules.test.ts`, each asserting the exact postings:

| Movement | Postings (account: amount) |
| --- | --- |
| Convert 125000 ARS into 100 USD | Banco −125000 ARS; clearing ARS +125000; Dólares +100 USD; clearing USD −100 |
| Convert 1000 USDC into 0.0125 BTC | −1000 USDC; clearing +1000; +0.0125 BTC; clearing −0.0125 |
| Spend 10 USD (bought at any price) | Gastos +10 USD; Dólares −10 USD |
| Salary 1000 ARS, 170 withheld | Banco +830; Ingresos −1000; tax expense +170 |
| Opening 500 USD | Dólares +500; Saldos iniciales −500 |
| Opening debt 20000 ARS | Tarjeta −20000; Saldos iniciales +20000 |
| Adjust Banco down 1000 ARS | Banco −1000; Diferencia sin conciliar +1000 |
| Transfer 0.5 BTC | from −0.5; to +0.5 |

Also: a reversal mirrors its entry; `balanceEntry` refuses ARS −100 with USD +100. Use case: a USD expense recorded from Inicio saves in a book with no rate and no lot.
- [ ] **Step 2: Run** `npx.cmd vitest run server/domain/rules`; expect failures (realized exchange postings, missing rate).
- [ ] **Step 3: Implement.** Callers stop loading rates and lots and writing lots or consumptions; `record-wallet-movement.ts` loses its rate and cost derivation. Delete tests of exchange gain or loss, lot cost, stale or missing rates and `LOT_IN_USE`.
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat!: record only the amounts typed, balanced per currency`

### Task 5: Cost lots leave the books; the database balances each currency

**Files:**
- Modify: `server/db/contract.prisma` (drop `Lot`, `LotConsumption` and their relations) and generated files; `server/application/ports.ts`, `testing/{memory-store,store-contract}.ts`, `use-cases/{replay-store,replay-workbook,export-ledger}.ts`, `server/infrastructure/prisma/store/index.ts`, `server/domain/index.ts`, `lib/forms/errors.ts`
- Create: a migration `per_currency_balance`
- Delete: `server/domain/lots/`, `store/lots.ts`, `server/db/lot-guards.db.test.ts`
- Test: `entry-integrity`, `migrations`, `immutability`, `roles-rls`, `schema-journal`, `write-side-guards` db tests, store contract, db testing worlds

**Interfaces:**
- Removes `LedgerTx.lots`, `NewConsumption`, `StoredConsumption`. The workbook keeps its `LotOrder` column, now empty, until Task 21.
- The memory store's entry invariant becomes: amounts sum to zero per currency.

- [ ] **Step 1: Write the failing db tests:** a four-posting conversion (−25000 ARS, +25000 ARS, +20 USD, −20 USD) commits; −100 ARS with +100 USD is refused as unbalanced although the functional amounts sum to zero; ARS netting with USD +20 alone is refused; a conversion of `0.000000000000000001` ETH into `0.00000001` BTC commits and reads back digit for digit.
- [ ] **Step 2: Run** `test:db`; expect the second to be accepted.
- [ ] **Step 3: Follow the Migration recipe** (it drops `lot` and `lot_consumption`). rawSql, after the drops: replace `ledger_guard_currency()` without its `lot` line; `DROP FUNCTION IF EXISTS` `ledger_guard_lot()` and `ledger_validate_lot()`; replace the balance check with:

```sql
CREATE OR REPLACE FUNCTION public.ledger_check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  off_currency uuid;
  off_total numeric;
BEGIN
  SELECT p."currencyId", SUM(p.amount) INTO off_currency, off_total
    FROM public.posting p WHERE p."entryId" = NEW."entryId"
    GROUP BY p."currencyId" HAVING SUM(p.amount) <> 0 LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'journal entry % is unbalanced: amounts in currency % sum to %', NEW."entryId", off_currency, off_total
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  RETURN NULL;
END
$fn$
```
- [ ] **Step 4: Delete** the lot code; per-task check and `test:db`.
- [ ] **Step 5: Commit** `feat(db): drop cost lots and balance entries per currency`

### Task 6: Leaving money below zero needs a confirmation (server)

Spec 4.3.

**Files:**
- Create: `server/domain/guards/below-zero.ts` (+ test), `server/application/below-zero.ts` (+ test)
- Modify: `server/application/errors.ts`, `use-cases/{post-operation,reverse-operation,correct-operation,record-wallet-movement,remove-wallet-movement}.ts`, `server/api/trpc.ts`, `server/api/routers/{operation,wallet}.ts`, `testing/{posting-world,wallet-world,rich-ledger}.ts`, tests that overdraw on purpose

**Interfaces:**
- `interface BelowZeroAccount { accountId: string; name: string; currency: string; current: string; resulting: string }`
- `accountsGoingBelowZero(input: { before: readonly PostedEntry[]; after: readonly PostedEntry[]; accounts: readonly Account[]; now: Date }): BelowZeroAccount[]` — non-system `ASSET` accounts whose balance, at **any** checked instant, is below zero in `after` and lower than in `before`. The instants are `now` and the date of each new entry dated after `now`. Each account is listed once, with the figures of its earliest failing instant; by name. Checking only the newest date is wrong: reversing a scheduled movement creates a future entry that would hide today's balance.
- `refusingBelowZero<T>(tx: LedgerTx, options: { now: Date; confirmed?: boolean }, work: () => Promise<T>): Promise<T>` — compares the entries before and after `work`; no new entry (a replay) or `confirmed` returns the result. Otherwise, with any account listed, throws, which rolls the transaction back.
- `BalanceBelowZeroError` (`BALANCE_BELOW_ZERO`, `accounts: BelowZeroAccount[]`); tRPC error data carries `belowZero`.
- The five use cases and their procedures take `confirmed?: boolean` **beside** the command or movement, never inside the stored payload. Workbook import does not use the wrapper.
- Test helpers pass `confirmed: true` unless a test says otherwise.

- [ ] **Step 1: Write the failing tests** (ARS, account Efectivo):
  - holds 1000, expense 1500 → refused `{current: "1000", resulting: "-500"}`, `lastSeq` unchanged; confirmed → saved, balance −500;
  - expense leaving exactly 0 → saved; at −500, an income of 200 → saved, an expense of 100 → asks;
  - income 1000, expense 800, annul the income → asks `200 → -800`;
  - balance 100 after an expense of 900, each case on a fresh book: correcting it to 950 saves unasked; correcting it to 1100 asks `100 → -100`;
  - holds 1000 today with a 1500 expense scheduled for 04-01 (confirmed when entered): correcting that expense to today's date asks `1000 → -500`;
  - Banco 1000 moves 500 to Efectivo, Efectivo spends 400; correcting the transfer into a 1200 expense from Banco lists both: Banco `500 → -200`, Efectivo `100 → -400`;
  - transfer, conversion and downward adjustment past zero ask; a card's opening debt of 20000 does not;
  - today 1000 with 900 scheduled for 04-01: an expense of 200 dated 04-15 asks `100 → -100`;
  - a past-dated expense that dips below zero only between two dates with positive balances today does not ask;
  - resending a confirmed request with the same key, without `confirmed`: replayed, one entry, no refusal.
  - Router: the refusal carries `data.belowZero` and `data.appCode`.
- [ ] **Step 2: Run** them; expect saves where refusals are expected.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat: ask before leaving an account below zero`

### Task 7: The confirmation dialog

**Files:**
- Create: `components/BelowZeroDialog/{BelowZeroDialog.tsx,types.ts,index.ts,BelowZeroDialog.ui.test.tsx}`, `lib/forms/useForm.ui.test.tsx`
- Modify: `lib/forms/{useForm,errors}.ts`, `components/Form/{Form.tsx,types.ts}`, `lib/testing/apiError.ts`

**Interfaces:**
- `belowZeroOf(error: unknown): BelowZeroAccount[] | undefined` (from `data.belowZero`).
- `useForm`'s `onSubmit` context becomes `{ idempotencyKey: string; confirmed: boolean }`.
- `FormState.belowZero?: { accounts: BelowZeroAccount[]; confirm(): Promise<void>; cancel(): void }`; on that refusal `formError` stays undefined.
- `Form` takes `belowZero?` and renders the dialog on `components/ui/Modal`: account name, "Saldo actual", "Saldo resultante" per account; buttons "Cancelar" and "Registrar igual".

- [ ] **Step 1: Write the failing UI tests:** a submit refused with two accounts shows both, with their figures; "Registrar igual" calls `onSubmit` again with `confirmed: true` and the **same** `idempotencyKey`; "Cancelar" closes, keeps the typed values and sends nothing. It works when the form is already inside a modal.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(ui): confirm a movement that leaves money below zero`

**Phase 1 check:** per-task check, `test:db`, then ask the owner before `npm.cmd run db:migrate`.

---

## Phase 2: Inicio

### Task 8: Inicio reads and records per currency (server)

**Files:**
- Modify: `use-cases/{get-wallet-overview,get-wallet-movements,record-wallet-movement}.ts`
- Test: their tests

**Interfaces:**
- `WalletOverview.available`, `.flows`, `.spending` are ordered with `orderByUse`. `available` has one figure per currency with a money account; the functional currency is no longer forced in. `.currency` becomes the first of that order (removed in Task 25).
- A `MOVE` between any two different currencies records a conversion and needs `received`.
- A conversion between any two currencies has a `draft`.

- [ ] **Step 1: Write the failing tests:** income 500000 ARS, expense 100000 ARS, conversion 125000 ARS → 100 USD: ARS available `275000`, earned `500000`, spent `100000`; USD available `100`, earned `0`, spent `0`. A downward adjustment of 1000 ARS then gives available `274000` and leaves earned and spent as they were. A move of 1000 USD into a BTC account with `received: "0.0125"` records a conversion whose movement shows both amounts and has a draft. FIAT comes before a busier crypto.
- [ ] **Step 2: Run**; expect the "use Nueva operación" refusal and the old order. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(home): read and record each currency on its own`

### Task 9: Quick entry without rates

**Files:**
- Modify: `app/(app)/l/[ledgerId]/components/QuickEntry/` (`hooks.ts`, `types.ts`, `consts.ts`, `utils.ts`, `QuickEntry.tsx`, `components/EntryForm/`), `lib/format/{rate.ts,index.ts}`
- Delete: `QuickEntry/components/RateField/`
- Test: `utils.test.ts`, `QuickEntry.ui.test.tsx`, `lib/format/rate.test.ts`

**Interfaces:**
- Produces (used by Tasks 11 and 12): `conversionRateText(given: { currency: string; amount: string }, received: { currency: string; amount: string }): string | undefined` — the currency with the smaller number is the base; rate = larger ÷ smaller, half-even to 8 decimals, through `rateText`; `undefined` unless both are positive.

- [ ] **Step 1: Write the failing tests:** 125000 ARS→100 USD and 100 USD→125000 ARS both give `1 USD = 1.250 ARS`; 1000 USD→0.0125 BTC gives `1 BTC = 80.000 USD`. UI: no tab has a rate field; "Convertir" offers every account in another currency, including USD→BTC; the received amount starts empty and the rate line appears once both are typed; a below-zero refusal opens the dialog and "Registrar igual" sends the **same** `at` with `confirmed: true`.
- [ ] **Step 2: Run**; expect failures.
- [ ] **Step 3: Implement.** Pass `belowZero` to the form; `useInstantOfAttempt` keeps the instant on `BALANCE_BELOW_ZERO` as it does on `CONCURRENCY`.
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(home): enter movements without rates`

### Task 10: Opening balance, annulment, movement list and first steps

**Files:**
- Modify, under `app/(app)/l/[ledgerId]/components/`: `OpeningBalanceDialog/components/OpeningBalanceForm/`, `RemoveDialog/components/RemoveForm/`, `MovementsSection/`, `FirstSteps/`, `AvailableSection/`, `FlowsSection/`; `use-cases/record-wallet-movement.ts`
- Test: `HomeScreen` UI test, `record-wallet-movement.test.ts`

**Interfaces:**
- `walletMovementSchema` loses `rate`.

- [ ] **Step 1: Write the failing UI tests:** the opening balance of a USD account asks only the amount; annulling an already-spent income of 1000 ARS opens the dialog (`200 → -800`) and confirming annuls; a conversion row shows `125.000 ARS` and `100 USD`; first steps lists no exchange rate step; currency cards keep the server's order.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement**, passing `confirmed` and `belowZero`.
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(home): drop rates and confirm from the home`

**Phase 2 check:** the owner tries Inicio on a new book.

---

## Phase 3: Nueva operación

### Task 11: The operation form asks only for amounts

The correction dialog uses the same form, so it changes here.

**Files:**
- Modify: `components/OperationForm/{OperationForm.tsx,hooks.ts,types.ts,utils.ts,consts.ts,components/*}`, `operations/new/components/NewOperationScreen/`, `journal/components/CorrectDialog/{utils.ts,components/CorrectForm/}`
- Delete: `OperationForm/components/{MissingRate,RateOverrideField,OriginalValue}/`
- Test: `OperationForm` unit and UI tests, `NewOperationScreen` UI test, `CorrectDialog/utils.test.ts`

**Interfaces:**
- `OperationValues` loses `executed`, `costKind`, `cost`, `overrideBase`, `overrideRate`, `overrideReason`; `Book` loses `functional` and `originalValue`; `original` loses `bookedValue`.
- `onSubmit(command, extra: { categoryId?: string; confirmed: boolean })`.
- `originalValues(item, accounts)`.

- [ ] **Step 1: Write the failing tests:** an opening of 500 USD builds a command with `accountId` and `amount` only; a conversion of 1000 USDC into 0.0125 BTC builds `from` and `to` only and shows `1 BTC = 80.000 USDC`; no type has a rate, cost or value field; refused below zero, "Registrar igual" records; correcting a conversion reopens its two amounts.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(operations): ask only for the amounts`

**Phase 3 check.**

---

## Phase 4: Movimientos

### Task 12: The journal without values

**Files:**
- Modify: `use-cases/get-journal.ts`, `journal/components/JournalTable/`, `journal/components/JournalEntry/`, `journal/components/ReverseDialog/components/ReverseForm/`, `lib/testing/journal.ts`
- Test: `JournalScreen` UI test, the journal's use-case test, `states.ui.test.tsx`

**Interfaces:**
- `JournalPosting` is `{ accountId, accountName, currency, amount }`.
- `JournalItem.conversion?: { from: { currency, amount }; to: { currency, amount } }` — on conversions and their reversals, both amounts positive, taken from the own-account postings.

- [ ] **Step 1: Write the failing tests:** a conversion of 125000 ARS into 100 USD returns that `conversion` and the screen shows both amounts and `1 USD = 1.250 ARS`; no posting shows "="; annulling a spent income asks, then annuls.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(journal): show each currency's amounts`

**Phase 4 check.**

---

## Phase 5: Reportes

### Task 13: Remove the bridge report

**Files:**
- Delete: `reports/bridge/`, `server/domain/reports/{bridge.ts,bridge.test.ts,book-identity.ts}`, `use-cases/get-net-worth-bridge.ts`
- Modify: `server/api/routers/report.ts`, `server/domain/{index.ts,integrity/check.ts}`, `lib/integrity/findings.ts`, `reports/components/ReportsScreen/consts.ts`, `lib/testing/reports.ts`
- Test: `ReportsScreen`, `check`, use-case report tests

**Interfaces:** removes `report.bridge` and `NET_WORTH_BRIDGE_MISMATCH`.

- [ ] **Step 1: Write the failing UI test:** Reportes lists no bridge link. **Step 2: Run**; expect failure.
- [ ] **Step 3: Delete.** **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(reports)!: remove the bridge report`

### Task 14: Patrimonio per currency

**Files:**
- Modify: `server/domain/reports/net-worth.ts`, `use-cases/{get-net-worth,reports-shared}.ts`, `server/api/routers/report.ts`, `reports/net-worth/components/`, `lib/testing/reports.ts`
- Delete: `NetWorthTable/utils.ts` (`rateUsed`)
- Test: `net-worth.test.ts`, `NetWorthScreen` UI test, use-case report tests

**Interfaces:**
- Produces: `ReportContext.currencyOrder: string[]` (via `orderByUse`), also used by Tasks 15 and 16.
- `netWorth({ accounts, entries, asOf, order }): { asOf: string; currencies: { currency: string; lines: { accountId; name; kind: "ASSET" | "LIABILITY"; balance: string }[]; total: string }[] }`; zero balances and system accounts are left out; figures are `toFixed()`.
- `report.netWorth` loses `displayCurrency`.

- [ ] **Step 1: Write the failing tests:** Banco 150000 ARS, Efectivo 5000 ARS, Tarjeta −20000 ARS, Dólares 500 USD, a BTC account with 0.00000001 → ARS total `135000`, USD `500`, BTC `0.00000001`, no overall total; a future-dated movement is excluded. UI: one block per currency in order; no currency selector, rate basis or unvalued banner.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(reports): net worth per currency`

### Task 15: Ingresos y gastos per currency

Adjustments leave the totals and get their own line (spec 4.5); today they are counted inside expenses.

**Files:**
- Modify: `server/domain/reports/flows.ts` (`incomeExpense`), `use-cases/get-income-expense.ts`, `routers/report.ts`, `reports/income-expense/components/`, `components/ReportToolbar/`, `lib/testing/reports.ts`
- Delete: `components/IncompleteBanner/`, `components/ReportBasis/` once nothing imports them; `server/domain/reports/valuation.ts`
- Test: `flows.test.ts`, `IncomeExpenseScreen` and `ReportToolbar` tests, use-case report tests

**Interfaces:**
- `incomeExpense({ entries, accounts, from, to, labels?, order }): { from; to; currencies: { currency; months: { month, income, expense, net }[]; categories: { accountId, name, kind, parentId?, byMonth, total }[]; totals: { income, expense, net }; unreconciled: { byMonth: Record<string,string>; total: string } }[] }`
- `unreconciled` is signed as its effect on the money (a downward adjustment is negative) and is in no total.
- A currency has a block when it has income, expense or unreconciled postings in the range. "No hubo ingresos ni gastos en este período" replaces the report only when there is no block.
- `ReportToolbar` loses the currency selector (`hasCurrency`).

- [ ] **Step 1: Write the failing tests.** One month: opening 50000 ARS, salary 500000 ARS, groceries 100000 ARS, income 200 USD, conversion 125000 ARS → 100 USD, transfer 10000 ARS, downward adjustment 1000 ARS, an expense of 5000 ARS then annulled. ARS: income `500000`, expense `100000`, net `400000`, unreconciled `-1000`. USD: income `200`, expense `0`, net `200`, unreconciled `0`. A period holding only a downward adjustment of 1000 ARS gives an ARS block with unreconciled `-1000`. Use case: a January expense of 100000 ARS corrected in February to 90000 gives January expense `90000` and February `0`. UI: one block per currency; "Diferencia sin conciliar" apart from totals; with only an adjustment, the screen shows "Diferencia sin conciliar" with −1.000, not just the empty message.
- [ ] **Step 2: Run**; expect `101000` of expense and mixed currencies. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(reports): income and expense per currency`

### Task 16: Flujo de fondos per currency

**Files:**
- Modify: `server/domain/reports/flows.ts` (`cashFlow`), `use-cases/get-cash-flow.ts`, `reports/cash-flow/components/CashFlowScreen/`, `lib/testing/reports.ts`
- Test: `flows.test.ts`, `CashFlowScreen` UI test, use-case report tests

**Interfaces:**
- `interface CashFlowFigures { opening; inflow; outflow; net; conversions; adjustments; closing }` (strings).
- `cashFlow({ entries, operations: ReadonlyMap<string, { type: string }>, accounts, from, to, order }): { from; to; currencies: { currency; months: ({ month } & CashFlowFigures)[]; total: CashFlowFigures }[] }`
- Only postings on non-system asset accounts. Column by the movement's operation type (a reversal takes the type of what it reverses): `INCOME` → inflow (net of withholdings), `EXPENSE` → outflow (positive), `CONVERSION` → conversions, `OPENING_BALANCE` and `ADJUSTMENT` → adjustments; `TRANSFER` nets to zero. `net = inflow − outflow`; `closing = opening + net + conversions + adjustments`.
- `opening` is the sum of **every** own-account posting dated before `from`, whatever the type of its movement (incomes, expenses, conversions and opening balances alike). A currency with a carried balance and no movement in the range still gets a block; one with neither gets none.
- Column headers: Saldo inicial, Entradas, Salidas, Neto, Conversiones, Ajustes y saldos iniciales, Saldo final.
- The screen says: "Entradas es lo que llegó a sus cuentas, ya descontadas las retenciones."

- [ ] **Step 1: Write the failing tests.** January: opening 100000 ARS, income 50000, expense 20000, conversion 25000 ARS → 20 USD, downward adjustment 1000, transfer 10000, an expense of 5000 whose annulment is dated in February (chosen by hand; by default it would be dated in January). Range January–February, ARS:

| | opening | inflow | outflow | net | conversions | adjustments | closing |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Jan | 0 | 50000 | 25000 | 25000 | -25000 | 99000 | 99000 |
| Feb | 99000 | 0 | -5000 | 5000 | 0 | 0 | 104000 |
| Total | 0 | 50000 | 20000 | 30000 | -25000 | 99000 | 104000 |

USD total: conversions `20`, closing `20`, the rest `0`. A second test, same entries, range February only: ARS opening `99000`, inflow `0`, outflow `-5000`, net `5000`, conversions `0`, adjustments `0`, closing `104000`; a USD block with opening `20`, closing `20` and the rest `0`. A third: an upward adjustment of 300, an opening of 100 USD and a conversion, each annulled with a date in the next month, cancel in their own columns. A fourth: `0.000000000000000001` ETH received keeps every digit. Use case: a January expense of 100000 ARS corrected in February to 90000 gives January outflow `90000` and February `0`. UI: one block per currency, monthly rows and a total, and the note about withholdings.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(reports): cash flow per currency`

### Task 17: Account statement without values

**Files:**
- Modify: `server/domain/reports/statement.ts`, `reports/statement/components/{StatementReport,StatementTable}/`, `lib/testing/reports.ts`
- Test: `statement.test.ts`, `StatementScreen` UI test

**Interfaces:** `{ accountId; currency?; opening: string; closing: string; lines: { date, entryId, operationId, seq, kind, description, type, amount, running }[] }`.

- [ ] **Step 1: Write the failing tests:** from an opening balance of 1000 USD, an expense of 250 and an income of 100 show running `750` then `850`, closing `850`; no column in another currency. **Step 2: Run**; expect failure.
- [ ] **Step 3: Implement.** **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(reports): statement in the account's currency`

**Phase 5 check.**

---

## Phase 6: Cotizaciones y ajustes

### Task 18: Remove Cotizaciones

**Files:**
- Delete: `app/(app)/l/[ledgerId]/rates/`, `use-cases/{add-exchange-rate,list-rates}.ts` and tests, `server/api/routers/rate.ts`
- Modify: `routers/root.ts`, `components/AppShell/consts.ts`, `preferences/components/PreferencesScreen/consts.ts`, `components/LedgerSwitcher/hooks.ts`, `lib/ledger/routes.ts`
- Test: `PreferencesScreen`, `AppShell`, `routes`, router and page-protection tests

**Interfaces:** removes `rate.*` and `addRatePath`. The rates port stays until Task 23 (import still writes rates).

- [ ] **Step 1: Write the failing UI test:** no menu or Preferencias entry leads to Cotizaciones. **Step 2: Run**; expect failure.
- [ ] **Step 3: Delete.** **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat!: remove exchange rates from the app`

### Task 19: Remove the display currency

Settings keeps the period lock and archiving, so the page stays.

**Files:**
- Delete: `settings/components/DisplayCurrencyForm/`, `server/api/routers/settings.ts`, `use-cases/set-display-currency.ts`
- Modify: `routers/root.ts`, `settings/components/SettingsScreen/`, `use-cases/{get-ledger-overview,reports-shared}.ts`, `lib/ledger/{access,types}.ts`, `lib/testing/ledgers.ts`
- Test: their tests

**Interfaces:** `LedgerOverview` and `CurrentLedger` lose `displayCurrency`; `ReportContext` loses `display`, `policy` and `rates`.

- [ ] **Step 1: Write the failing UI test:** Ajustes shows no display currency, rate source or rate age. **Step 2: Run**; expect failure.
- [ ] **Step 3: Delete.** **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat!: remove the display currency setting`

**Phase 6 check.**

---

## Phase 7: Importar y exportar

### Task 20: Rates leave the workbook

**Files:**
- Modify: `server/application/workbook/{schema,model,keys,rows,parse-rows,plan-import,instructions}.ts`, `use-cases/{export-ledger,build-template,replay-workbook,replay-store,preview-import}.ts`, `server/domain/rules/types.ts` (`RULE_VERSION`), `testing/{workbook,large-workbook,rich-ledger}.ts`
- Test: their tests, `reader`, `workbook-http`, `round-trip.db`, `import.db`

**Interfaces:**
- `WORKBOOK_SCHEMA_VERSION = 4`, `RULE_VERSION = 2`.
- No `Rates` sheet, `RATE` key prefix, `WorkbookData.rates`, `ImportSummary.rates` or rate overrides added on export.

- [ ] **Step 1: Write the failing tests:** an export has no rates sheet; a version 3 file is refused with `el archivo viene de una versión anterior de OhMyGold (formato 3) y no se puede importar; solo se lee el formato 4`; exporting and importing a book with a conversion of 125000 ARS into 100 USD gives the same balances; instructions mention no rate.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.** A version above 4 keeps the current message.
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(excel)!: drop rates from the workbook`

### Task 21: Functional values and lot order leave the workbook

**Files:**
- Modify: `workbook/{schema,model,rows,parse-rows,plan-import,totals,instructions}.ts`, `use-cases/{export-ledger,build-template,replay-workbook,preview-import}.ts`, `server/api/workbook-http.ts`, `import-export/components/PreviewReport/`
- Test: their tests, `ImportExportScreen`, `round-trip.db`

**Interfaces:**
- `Journal` is `AccountKey, Currency, Native` (label "Saldo"); no `Meta.FunctionalCurrency`, no `LotOrder`.
- `accountTotals(entries)` returns `{ accountId, currency, native }[]`.
- Until Task 25, replay creates the ledger with `STARTER_WALLET.functionalCurrency`.
- The version stays 4 (not released in between).

- [ ] **Step 1: Write the failing tests:** those columns are absent; a journal balance of `99.99` USD against operations adding to `100` is refused naming both figures; preview shows balances in their own currency only.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.**
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(excel)!: drop converted values from the workbook`

### Task 22: The import preview lists accounts below zero

**Files:**
- Modify: `use-cases/{replay-workbook,preview-import}.ts`, `import-export/components/PreviewReport/`
- Test: `preview-import.test.ts`, `ImportExportScreen` UI test

**Interfaces:** `ImportPreview.belowZero: { accountKey: string; accountName: string; currency: string; balance: string }[]` — non-system asset accounts below zero as of now. The import never asks.

- [ ] **Step 1: Write the failing tests:** Efectivo with opening 1000 ARS and expense 1500 lists `-500`; a card owing 20000 is not listed; the import still succeeds. UI shows "Cuentas que quedan en negativo".
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.** **Step 4: Per-task check.**
- [ ] **Step 5: Commit** `feat(excel): warn about accounts left below zero`

**Phase 7 check.**

---

## Phase 8: New book and clean-up

### Task 23: Postings stop carrying a value and a rate (code)

Mechanical, with many test fixtures.

**Files:**
- Delete: `server/domain/rates/`, `infrastructure/prisma/store/rates.ts`
- Modify: `domain/ledger/types.ts`, `ledger/balance-entry.ts`, `reversal/reverse.ts`, `rules/helpers.ts`, `integrity/balances.ts`, `reports/{balances,fixtures}.ts`, `domain/testing/fixtures.ts`, `domain/index.ts`, `application/{commands,ports}.ts`, `testing/{fixtures,memory-store,store-contract}.ts`, `store/{entries,index}.ts`, `prisma/mappers.ts`
- Test: whatever constructs a posting

**Interfaces:**
- `PlannedPosting { accountId; currency: Currency; amount: Decimal }`; `PostedPosting` adds `id`.
- `computeBalances` keeps `{ native }` per account; `BalanceLine` loses `functional`.
- `postCommandSchema` loses `cost`, `executedFunctional`, `rateOverrides`; a test shows each is refused.
- Until Task 24 only the Prisma store knows the old columns: `functionalAmount = amount`, `rate = 1`, `rateSource = 'identity'`, `rateEffectiveAt` = the entry's date, `rateOrigin = 'DERIVED'`.

- [ ] **Step 1: Write the failing test:** commands with `cost` or `rateOverrides` are refused. **Step 2: Run**; expect acceptance.
- [ ] **Step 3: Remove** the fields and follow the type errors. **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `refactor!: a posting is an account, a currency and an amount`

### Task 24: The database drops rates and values

**Files:**
- Modify: `contract.prisma` (drop `ExchangeRate`, `RateSourceType`, `RateOrigin` and posting's `functionalAmount`, `rate`, `rateSource`, `rateId`, `rateEffectiveAt`, `rateOrigin`), generated files, `store/entries.ts`, `prisma/mappers.ts`, `db/testing/world.ts`
- Create: a migration `drop_exchange_rates`
- Test: db tests

- [ ] **Step 1: Write the failing db test:** `migrations.db.test.ts` expects no `exchange_rate` table and a posting with none of those columns. **Step 2: Run**; expect failure.
- [ ] **Step 3: Follow the Migration recipe.** rawSql replaces `ledger_guard_currency()` without its `exchange_rate` line; drop any trigger or function that then names a dropped object.
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(db)!: drop exchange rates and converted values`

Ask the owner before `npm.cmd run db:migrate`.

### Task 25: A new book is only a name

**Files:**
- Modify: `use-cases/{create-ledger,create-starter-wallet,get-ledger-overview,get-wallet-overview,replay-workbook,run-integrity-check}.ts`, `wallet/consts.ts`, `ports.ts`, `testing/{memory-store,store-contract,fixtures}.ts`, `store/{ledgers,members}.ts`, `unit-of-work.ts`, `routers/ledger.ts`, `components/LedgerForm/`, `lib/testing/ledgers.ts`
- Test: their tests, `LedgerForm` and `LedgerSwitcher` UI tests

**Interfaces:**
- `createLedger({ ledgerId, name, actor })`; `ledger.create` takes `{ ledgerId, name }`.
- `LedgerRecord`, `LedgerSummary`, `LedgerOverview` lose the functional currency, rate source and rate age; `WalletOverview` loses `currency`; `members.displayCurrency` and `setDisplayCurrency` go.
- Until Task 26 the Prisma store alone writes ARS into `ledger.functionalCurrencyId`.
- Anything that preselected the functional currency preselects the first currency in order.

- [ ] **Step 1: Write the failing tests:** the new book form has only "Nombre"; the starter wallet still has Banco ARS, Efectivo ARS and Dólares USD; with the current book failing to open, the switcher still lists books and offers a new one.
- [ ] **Step 2: Run**; expect failures. **Step 3: Implement.** **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat!: a new book only needs a name`

### Task 26: The database drops the functional currency and settings

**Files:**
- Modify: `contract.prisma` (drop `ledger.functionalCurrencyId`, `defaultRateSource`, `rateMaxAgeDays`, their checks, `ledger_member.displayCurrencyId`, relations), generated files, `store/{ledgers,members}.ts`, `db/testing/world.ts`, `infrastructure/prisma/testing/world.ts`
- Create: a migration `drop_ledger_valuation_settings`
- Test: db tests

- [ ] **Step 1: Write the failing db test:** a ledger inserts with only a name and creator; the trigger list has no `ledger.ledger_currency_in_scope` or `ledger_member.ledger_member_currency_in_scope`. **Step 2: Run**; expect failure.
- [ ] **Step 3: Follow the Migration recipe.** rawSql drops those two triggers **before** the column drops, and replaces `ledger_guard_ledger()` (no functional currency rule, `lastSeq` rule kept) and `ledger_guard_currency()` (no `ledger` line).
- [ ] **Step 4: Per-task check and `test:db`.**
- [ ] **Step 5: Commit** `feat(db)!: drop the functional currency`

Ask the owner before `npm.cmd run db:migrate`.

### Task 27: Final sweep

**Files:** `server/db/README.md`, `README.md`, any leftover found.

- [ ] **Step 1: Search** outside released migrations and `docs/` for `functional`, `rate`, `lot`, `valuation`, `REALIZED_FX`, `ROUNDING`, "cotiza", "tipo de cambio". Remove dead code, texts and comments; the conversion's informative rate is the one that stays.
- [ ] **Step 2: Run** `npm.cmd test`, `npx.cmd tsc --noEmit`, `npm.cmd run lint`, `npm.cmd run test:db`. Ask the owner before `npm.cmd run build` while the dev server runs.
- [ ] **Step 3: Commit** `chore: remove the last traces of valuation`

**Phase 8 check:** the owner creates a book, records one movement of each kind, converts between two non-peso currencies, goes below zero once, and reads every report.
