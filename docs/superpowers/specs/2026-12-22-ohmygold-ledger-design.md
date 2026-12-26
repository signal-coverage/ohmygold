# OhMyGold — Personal Finance Ledger: Design

Status: DRAFT for review (not yet approved). Date: 2026-12-22.
Audience: the builder who will plan and implement this, plus two reviewers (banking-consistency reviewer and accountant/auditor).

## 1. Intent

Build a personal finance application with the rigor of professional bookkeeping: double-entry, multi-currency (fiat and crypto), append-only history, full auditability. It must clearly separate **movements of funds** (moving value between my own accounts) from **economic results** (real income and expense), so that reports never mislead.

Primary user today: one person (Argentina; salary paid in USDC, expenses in ARS). The design must be **multi-user ready** from day one, but multi-user features are not built now.

Priority order (absolute): **accounting correctness > data integrity > correct classification > features > aesthetics.**

## 2. Goals, non-goals, anti-goals

Goals
- Every operation is classified into a coherent accounting treatment and posts balanced double-entry lines.
- Any user can choose a **functional currency** (any supported currency) when creating a ledger. Income, opening balances and salaries can be entered in **any** currency; the functional currency is only the default.
- Historical values are never recalculated with today's rates. Net worth can still be shown at current rates.
- Nothing disappears: corrections are reversals; every change is auditable.
- Excel import/export as backup and sharing (copy semantics).
- Reusable UI components following the project's component convention (section 11).

Non-goals (for now)
- Bank/exchange API integrations (architecture must allow them later).
- Tax filing or tax advice; inflation-adjusted reports (listed as a later idea).
- Real-time sync between users sharing a ledger (sharing is a file copy).
- Mobile native app.

Anti-goals (a failure even if it "works")
- Mutable history, hard deletes of financial data.
- Reports that count transfers or conversions as income/expense.
- Silent fallbacks (e.g. using the nearest or a future exchange rate without telling the user).
- Floating-point money anywhere.
- Feature breadth bought at the cost of reliable numbers.

## 3. Constraints and stack

Existing repo is an empty scaffold: Next.js 16.5 (App Router), React 19, Prisma, tRPC 11, TanStack Query, Clerk, HeroUI v3, Zod 4, Husky/lint-staged/Prettier. No schema, no commits yet.

- `AGENTS.md` warns this Next.js has breaking changes: **read the relevant guide in `node_modules/next/dist/docs/` before writing any code.**
- `package.json` pins `prisma ^8.0.0-rc` but `@prisma/client ^7.10`: align the versions first (builder's call).
- Database: **PostgreSQL** (my call): exact `numeric` types, triggers for immutability. SQLite is rejected (no real decimal type).
- Money type: Prisma `Decimal` / decimal.js in code, `numeric(38,18)` in the database. Never `number`.
- Strict TDD is enabled for this user: the domain layer is written test-first. A test runner (Vitest suggested) must be added.
- Artifacts (code, UI copy, docs) are in English. The user chats in Spanish.

## 4. Approaches considered

A. Pure general ledger (user enters debits/credits). Rejected: hostile daily UX.
B. Simple transactions, balance = sum (the model used by MoneyManagerEx). Rejected: no FX result, no reversals, no audit; reviewed upstream and confirmed insufficient.
**C. Typed operations that generate immutable double-entry journal entries (CHOSEN by the user).** The user records business events (salary, conversion, transfer); a posting-rules engine produces balanced entries. The ledger is append-only.

Reference review (MoneyManagerEx): copy cross-currency transfers carrying both amounts, rate table unique per (currency, date), fiat/crypto currency kind, per-currency scale, soft delete, transfers excluded from income/expense by type, split lines, polymorphic tags/attachments. Avoid: single-entry, floating-point money, almost no foreign keys, nearest-date (even future) rate fallback, no per-transaction rate/base amount, no audit trail, hard delete ("permanently delete"), no reversals, no loan model, single-currency investments.

## 5. Conceptual corrections to the original brief

1. **Loan example is right**, with nuances: interest is income (recognized when received in the MVP, i.e. cash basis; accrual is a later option). A loan in a foreign currency creates unrealized FX on the receivable.
2. **"Conversions are not income or expense" is right for the principal but incomplete.** Fees are expenses; a realized FX gain/loss exists when disposing of currency acquired at a different cost; the spread vs. market is a cost. Crucially, the outgoing leg must be credited at its **carrying cost**, not at market value: otherwise a currency account ends with a zero native balance but a non-zero functional balance, and the gain is never recognized (accountant review, blocker). This forces cost tracking (lots) into the MVP.
3. **"Never recalculate history at today's rate" is right for flows** (income, expenses, conversions keep their historical valuation) **but wrong for balances**: net worth must be remeasured at current rates. Both views must exist, and the difference between them is *unrealized FX*, shown explicitly.
4. **USDC/USDT are not USD.** Treat each as its own currency with its own rate table (never hard-code 1:1; depegs exist).
5. **"Which dollar?"** In Argentina several USD/ARS rates coexist (official, MEP, CCL, blue/crypto). The rate **source** is part of every rate and the ledger has a configurable default source per pair.
6. **Missing foundations**: opening balances (an Equity entry; without it nothing balances), a functional currency, rounding rules, time zones (store UTC instant plus the user's local date), period lock/close, equity vs. net worth terminology.
7. **"Edit/delete an operation"** must mean reverse-and-repost, never overwrite.
8. Later ideas not in scope: inflation-adjusted (real) values for ARS, tax-oriented reports. Both need the accountant.

## 6. Domain model

Conventions: every table has `id` (UUID/cuid), `ledgerId`, `createdAt`, `createdBy` (Clerk user id). Debits are positive, credits negative.

### Identity and tenancy
- `Ledger`: name, `functionalCurrencyId` (**immutable**), `timezone` (IANA, e.g. `America/Argentina/Buenos_Aires`), `lockedThrough?` (date; no posting or reversal may have an `effectiveDate` on or before it), status `ACTIVE | ARCHIVED` (archived = read-only), `sourceExportCode?`, `lastSeq` (see section 10).
- `LedgerMember`: `ledgerId`, `userId` (Clerk), role (`OWNER` now; `EDITOR/VIEWER` later), `displayCurrencyId` (changeable per member; only translates reports).
- Every query is scoped by a ledger the session user is a member of. The `ledgerId` is never trusted from the client.

### Currencies and rates
- `Currency`: code, name, `kind FIAT | CRYPTO`, `scale` (decimals), `ledgerId` nullable (null = system catalog; set = custom, user-defined).
- `ExchangeRate` (append-only): `baseCurrencyId`, `quoteCurrencyId`, `rate`, `effectiveAt` (instant), `source`, `sourceType MANUAL | IMPORTED | API`, `supersedesId?`. A correction creates a new row.
- `LedgerRateSetting`: default source per currency pair.

### Chart of accounts
- `Account`: `kind ASSET | LIABILITY | EQUITY | INCOME | EXPENSE`, name, `parentId?` (tree), `currencyId?` (required for ASSET/LIABILITY: one currency per account; null for INCOME/EXPENSE/EQUITY), `subtype` (BANK, CASH, WALLET, EXCHANGE, CRYPTO_WALLET, INVESTMENT, RECEIVABLE, PAYABLE, CUSTOM; for INCOME/EXPENSE the subtype is the category), `isSystem`, `status OPEN | CLOSED`, `openedAt`.
- In the UI, "Account" means ASSET/LIABILITY and "Category" means INCOME/EXPENSE (a category is 1:1 with its ledger account; no double mapping). System accounts seeded per ledger: Opening Balances (EQUITY), Realized FX Gain and Realized FX Loss (separate, non-operating "financial results"), FX Clearing per currency, Rounding, Unreconciled Difference (used by adjustments), Bank & Platform Fees, Interest Income, Taxes.
- `Tag`, `OperationTag`: free-form labels.

### Operations and journal (the core)
- `Operation`: `type`, `effectiveAt` (instant), `effectiveDate` (local date in the ledger timezone, derived and checked by the database), `recordedAt` (set by the database `now()`, never by the client), `description`, `externalRef?`, `payload` (typed JSON validated per type with Zod), `ruleVersion`, `idempotencyKey`, `reversesOperationId?`, `supersedesOperationId?`, provenance for imported rows (`originalRecordedAt?`, `originalCreatedBy?`). **Fully immutable**: there is no stored status. "Reversed" is derived from the existence of a reversal operation. Constraints: unique `(ledgerId, idempotencyKey)`, partial unique index on `reversesOperationId`, unique `(ledgerId, externalRef)` where not null.
- `JournalEntry`: `operationId`, `effectiveAt`, `kind POSTING | REVERSAL`, `reversesEntryId?`, `seq` (per-ledger, monotonic, unique with `ledgerId`). Statements are ordered by (`effectiveAt`, `seq`). Postings can only be inserted in the same transaction that creates their entry; the entry is then sealed.
- `Posting`: `entryId`, `accountId`, `currencyId`, `amount` (signed, in the posting currency), `functionalAmount` (signed, in the ledger functional currency), and the rate snapshot: `rate` (one canonical direction per pair; inverse rates are never stored), `rateSource`, `rateId?`, `rateEffectiveAt`, `rateOrigin TABLE | USER_OVERRIDE | DERIVED`. Rate-table edits never change history. `functionalAmount = round_half_even(amount × rate, functional scale)`, enforced by a database check with a tolerance of one minor unit; when the posting currency is the functional one, `rate = 1` and `functionalAmount = amount`.
- `Attachment`: `operationId`, name, storage key, SHA-256.
- `Lot` (**per account**, decided by the user on 2026-12-22): `accountId`, `currencyId`, `acquiredAt`, `qtyInitial`, `qtyRemaining`, `unitCostFunctional`, `costRemainingFunctional` (exact remaining cost, so partial consumption never leaves a minor unit behind), `sourcePostingId`, `voided`. `LotConsumption`: `lotId`, `postingId`, `qty`, `costFunctional`. A lot lives in the account that holds the units: it is created in the receiving account, a disposal consumes only the source account's lots (FIFO by `acquiredAt`), and a transfer between own accounts moves lots (consumes the source lots and creates destination lots with the same `acquiredAt` and cost). Per account, the sum of open lot quantities equals the native balance and the sum of their remaining cost equals the functional balance. Lots are derived records written in the same transaction as the posting that creates or consumes them, and are reversed with it. In the MVP (confirmed by the user on 2026-12-22, see section 13).
- `BalanceAssertion`: `accountId`, `asOf`, `nativeAmount`, `evidenceRef?` (a statement balance the user declares; the integrity check compares it with the derived balance).
- `Operation.evidenceRef?`: optional bank reference or transaction hash.
- Planned, schema reserved but not built in the MVP: `Contact`, `LoanAgreement`, `RecurringRule`, `Budget`, `ReconciliationMark` (a separate table so postings stay immutable).

### Audit and import records
- `AuditLog` (append-only hash chain): `actorId`, `action`, `entityType`, `entityId`, `at`, `before?`, `after?`, `seq`, `prevHash`, `hash` (SHA-256 of prevHash plus the canonical payload: RFC 8785-style canonical JSON, decimals as strings). The chain is per ledger; its head hash is written to the export `Meta` sheet so tampering is detectable outside the database.
- `ImportRecord`: `exportCode`, `fileHash`, `importedAt`, `resultingLedgerId`.

### Integrity enforced in the database (not only in code)
- Postgres triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on `Operation`, `JournalEntry`, `Posting`, `AuditLog` and `ExchangeRate`.
- Two database roles: a migration/owner role, and an application role with only `INSERT` and `SELECT` on those tables (so the app cannot bypass the triggers).
- Foreign keys everywhere (the upstream reference has almost none), all `ON DELETE RESTRICT`. Child tables use **composite FKs** `(ledgerId, id)` so a row in ledger A can never reference a row of ledger B.
- A deferred constraint trigger checks that each `JournalEntry` sums to zero in `functionalAmount`, and that postings are only added in the transaction that created the entry.
- Triggers also enforce the amount scale per currency, the `functionalAmount` rounding check, and the immutability of `Ledger.functionalCurrencyId`, `Account.currencyId`, `Currency.scale` (once referenced) and system catalog currencies.
- Postgres Row-Level Security keyed by `SET LOCAL app.ledger_id` is recommended as a second line of defence; every repository query also filters by `{id, ledgerId}`.

## 7. Business rules and validations

R1. Each entry balances: sum of `functionalAmount` = 0 (exact decimal arithmetic). Rounding is half-even at the currency scale; a residue of at most one minor unit per posting goes to the system `Rounding` account (functional currency), anything larger is rejected. Rounding residue is never mixed with FX Difference. In addition, native amounts net to zero **per currency** (conversions go through FX Clearing accounts, section 8).
R2. Postings are immutable. A correction is a full mirror reversal plus, if needed, a new operation linked by `supersedesOperationId`; both steps run in one transaction (`CorrectOperation`). An operation can be reversed once (partial unique index) and a reversal cannot itself be reversed. The mirror copies `amount`, `functionalAmount` and the original rate snapshot; it never looks rates up again.
R3. ASSET/LIABILITY accounts accept postings only in their own currency. INCOME/EXPENSE/EQUITY accept any currency.
R4. Every posting carries `functionalAmount`. If the posting currency differs from the functional one, a rate is required.
R5. **Rate lookup**: the latest rate at or before `effectiveAt` from the ledger's default source for that pair. **Never a future rate. Never silently stale**: if none exists or it is older than a configurable threshold, the user must provide a rate or the operation is rejected. Cross rates by triangulation are never silent: a derived rate is allowed only as an explicit, flagged `DERIVED` origin. A user override requires a reason. Transactions are valued at the actually executed rate when the user provides it; assets are valued at the bid side; one report never mixes rate sources.
R6. Transfers never touch INCOME or EXPENSE accounts. From and to accounts must differ.
R7. Amount precision is validated against the currency `scale`. User input amounts are positive; direction comes from the operation type.
R8. Functional currency is immutable. Display currency is a presentation setting that never writes to the journal.
R9. A closed account has a zero balance and accepts no new postings; a reversal into a closed account is rejected (reopen it first). An archived ledger is read-only.
R10. Reports sum **all** journal entries, originals and reversals alike, so a reversed pair nets to zero. Reversal state is display-only and never filters reports.
R11. Duplicate warning (not a block): same account, date, amount and description already exists.
R12. Reversal date: the mirror entry takes the original's own date by default; when that date is locked it is dated **today**, so issued periods are never silently restated; the user may explicitly backdate it into an open period. `Ledger.lockedThrough` only moves forward and any reopening is audited. A correction after the lock goes into the first open period and references the original operation (`CorrectOperation`). (Accountant review, section 15.) In a correction of a locked original, the reversal is dated by default with the replacement's instant, never later than now, instead of today; when the replacement is not dated after now, the pair lands in one open period and moves it by the difference alone. A plain annulment of a locked original is still dated today.
R13. Operations dated before the account's `openedAt` are rejected (reversal mirrors are exempt).
R14. Every mutating use case writes an `AuditLog` row in the same database transaction.
R15. Every mutating use case takes a client-generated `idempotencyKey`. Replaying the same key and payload returns the original result; the same key with a different payload is a 409 conflict.
R16. Writers are serialized per ledger (row lock or advisory lock on the ledger) for the hash chain, `seq` allocation, reversals, account close and ledger archive. Serialization failures are retried.
R17. `effectiveDate` must equal the local date of `effectiveAt` in the ledger timezone. `recordedAt` comes from the database clock. Future-dated entries are excluded from "current" balances.
R18. Reports can be run "as of" a past `recordedAt` to reproduce what the user saw earlier.
R19. Translation to the display currency: flows use the rate at their transaction date; balances use the closing rate of the report date; the difference is shown as a **translation difference**. Every report is labelled with its rate source and valuation basis.
R20. **Carrying cost**: any disposal of a non-functional currency (conversion, expense paid from a foreign account, fee) credits the asset at its carrying cost (FIFO over the lots of the source account by default; one method per ledger, never changed retroactively). The counter-leg is valued at the executed/spot value, and the difference goes to Realized FX Gain or Loss. Transfers between own accounts in the same currency move the lots (and their cost) to the destination account, they do not realize anything. Reversing an operation restores the lots it consumed. Invariant (per account): an account whose native balance is zero has a zero functional balance, and its open lots reconcile with both balances.
R21. An opening balance in a non-functional currency requires its functional cost (it becomes a lot), or is flagged "assumed at market on the opening date". Otherwise later realized gains would be fabricated.
R22. Operations may carry several category lines (splits), e.g. gross salary with withholdings (Dr Bank net, Dr Taxes, Cr Income gross). The MVP UI may offer a single line; the model supports many.
R23. Adjustments require a reason and post to the `Unreconciled Difference` account, labelled as such in reports.

## 8. Accounting treatment by operation

`Dr` debit, `Cr` credit. "P&L" = affects the income statement. FX legs use the posting's own rate snapshot.

| Operation | Entry | P&L | Phase |
|---|---|---|---|
| Opening balance | Dr Asset / Cr Equity:Opening Balances (Liability: reverse); non-functional currency needs its functional cost (creates the lot) or is flagged "assumed at market" | No | MVP |
| Income (salary, other) in any currency | Dr Asset (account currency; creates a lot at spot cost) / Cr Income:Category (split lines allowed) | Yes, at value on receipt date | MVP |
| Expense / purchase / service | Dr Expense:Category at spot value / Cr Asset at carrying cost; difference to Realized FX Gain/Loss when the asset is non-functional | Yes (plus FX result, separate) | MVP |
| Transfer between own accounts, same currency | Dr Asset B / Cr Asset A (+ fee: Dr Expense:Fees) | No (fee only) | MVP |
| Conversion between currencies | Out leg credited at **carrying cost** (lots), in leg debited at the **executed** value, through FX Clearing accounts so each currency nets to zero; difference to Realized FX Gain or Loss; optional separate fee. See the worked example below | No for principal; fee and realized FX separate lines | MVP |
| Balance adjustment | Dr/Cr Asset vs Unreconciled Difference, reason required | Yes, labelled | MVP |
| Reversal | Exact mirror of the original entry | Nets to zero | MVP |
| Loan given | Dr Asset:Receivable(contact) / Cr Asset:Bank | No | Later |
| Repayment of loan given | Dr Asset:Bank / Cr Receivable (principal); interest: Cr Income:Interest | Interest only | Later |
| Loan received | Dr Asset:Bank / Cr Liability:Payable | No | Later |
| Repayment of loan received | Dr Liability / Cr Asset:Bank; interest: Dr Expense:Interest | Interest only | Later |
| Investment purchase | Dr Asset:Investment / Cr Asset:Bank | No | Later |
| Investment sale | Dr Bank / Cr Investment (at cost) and the difference to Income/Expense:Realized gain | Gain/loss only | Later |
| Crypto buy/sell | A conversion with lots: the disposal consumes lots (FIFO default) and the difference is realized gain/loss | Gain/loss only | Later |
| Interest / yield received | Dr Asset / Cr Income:Interest | Yes | Later (category usable in MVP) |
| Taxes paid | Dr Expense:Taxes / Cr Asset | Yes | Later (category usable in MVP) |
| Credit card purchase | Dr Expense / Cr Liability:Card; card payment = transfer to liability | Yes at purchase | Later |

Valuation notes
- Realized FX Gain/Loss and rounding residue are separate system accounts, shown as their own report lines ("financial results"), never inside operating categories.
- Unrealized FX is **not posted** in the MVP; it is reported through the net worth bridge (section 9), which must reconcile exactly.
- **Worked example (illustrative numbers, functional currency ARS).** Convert 1,000 USDC with carrying cost 1,200,000 ARS into 998 USD, executed value 1,250,000 ARS:
  - Cr Asset:USDC −1,000 USDC, functional −1,200,000 (at cost, consuming FIFO lots)
  - Dr FX Clearing:USDC +1,000 USDC, functional +1,250,000
  - Dr Asset:USD +998 USD, functional +1,250,000 (creates a lot at 1,250,000)
  - Cr FX Clearing:USD −998 USD, functional −1,250,000
  - Cr Realized FX Gain, functional −50,000 (balances the entry: the cost-to-executed difference)
  - Check: functional sum = 0; USDC native sum = 0; USD native sum = 0; the USDC account's native and functional balances fall together.
  - The exact line layout is for the builder to confirm with the accountant; the invariants above are fixed.

## 9. Functional modules

MVP: Identity and Ledgers (create, select, archive) · Currencies and Rates (manual) · Accounts and Categories (chart of accounts UI) · Operations (income, expense, transfer, conversion, opening balance, adjustment, reversal) · Journal viewer (read-only) · Cost-flow lots and realized FX · Balance assertions · Reports · Audit and integrity check · Settings (display currency).
v1.1: Excel import/export + Templates.
Later: Loans and Contacts · Investments and crypto portfolios · Recurring and pending operations · Budgets and savings goals · Attachments · Reconciliation · Cards · Automatic rate fetch · Integrations · Shared-ledger sync.

Reports (MVP): balance per account (native currency); net worth in the display currency (balances at current rates); income vs. expense by category and by month (flows at historical rates, transfers excluded by construction); realized FX result as its own line; cash-flow by month; account statement with running balance. Every report states its rate source and valuation basis.
**Net worth bridge** (MVP, required so P&L and net worth never contradict each other): change in net worth = income − expenses + realized FX + unrealized FX + translation difference + opening and equity entries. It must reconcile exactly; the integrity check asserts it.
Integrity check (MVP), run in a read-only `REPEATABLE READ` transaction. Balances are derived by `SUM` over postings (no balance cache in the MVP; if a snapshot table is added later it is updated in the same transaction and verified here). It checks: each entry sums to zero (functional and per currency); `functionalAmount ≈ round(amount × rate)`; posting currency equals account currency; no cross-ledger references; each reversal mirrors its original exactly; no `seq` gaps; closed accounts have a zero balance; the audit hash chain; and any user-declared balance assertions.

## 10. Architecture

Hexagonal-lite (the user's preferred style):
- **domain**: pure TypeScript, no framework. Money value object, rate lookup, posting-rules engine (one rule set per operation type, versioned), invariants. Test-first.
- **application**: use cases (PostOperation, ReverseOperation, CreateLedger, ImportWorkbook...) each running in one DB transaction that also writes the audit log.
- **infrastructure**: Prisma repositories, Clerk, Excel adapter, hashing.
- **interface**: tRPC routers (Zod-validated) and Next.js pages. Authorization middleware resolves ledger membership.
- **Concurrency**: each use case runs in one transaction that first locks the ledger row (or takes a per-ledger advisory lock), allocates the next `seq`, writes entries and the audit row, and commits. Status-like transitions are guarded (`UPDATE ... WHERE` with the expected state). Prisma interactive transactions default to a 5 s timeout: long operations (imports) need a longer timeout or bulk/raw SQL.
- Folder layout is the builder's call; the layers and dependency direction are fixed.
- Excel library: builder's call. Constraints: `.xlsx` only, no macros, cells read as values (formulas are never evaluated), size and row limits.

## 11. Frontend conventions (user-defined, must be followed)

- A component used in **2+ places** lives in the **global** `components/` folder. A component used once or specific to a page/section lives in that page's own `components/` folder. When a local component is needed a second time it is **promoted** to the global folder.
- Each component is a folder with separate files: `Component.tsx` (rendering and minimal local logic only), `styles.ts`, `consts.ts`, `types.ts`, `hooks.ts`, `utils.ts`, `index.ts` (omit empty ones). Nothing but rendering lives in the `.tsx`.
- A part of a component that can stand alone becomes a child component in a `components/` subfolder of that component, following the same rules **recursively**, until each file is minimal.
- HeroUI is the base library; the project will customize it. My call: pages never import `@heroui/react` directly; they import the project's own wrapper components, so customization lives in one place. Always reuse existing own components before creating new ones.
- Styling is Tailwind v4 classes (prettier-plugin-tailwindcss is installed): `styles.ts` holds class-name constants / variants.
- Icons are SVG files in a shared icons folder, never inline in `.tsx`.
- Global `components/` sits at the repository root next to `app/` (the repo has no `src/`).

## 12. Excel import/export (single format)

- One `.xlsx` format. The downloadable **Template** (in a "Templates" section) is the same schema as an export, empty, with header rows, dropdown validations, an Instructions sheet and example rows.
- Sheets: `Meta` (schema version, export code, functional currency, exported at), `Currencies`, `Accounts`, `Categories`, `Rates`, `Operations`, `Tags`, and `Journal` (informational, used for verification).
- Rows reference each other with **local keys** (e.g. `ACC-1`). Import creates **new IDs** in a **new ledger**. It never restores original IDs (copy semantics, decided by the user).
- Operations are imported with their explicit rates (so rule changes cannot alter history). After import, balances per account computed from the regenerated journal must match the `Journal` sheet totals, otherwise the import is rejected with a report.
- **Preview mode**: parse and validate in memory, show reports read-only, persist nothing. Validation errors point to sheet and cell.
- **Replace mode** (when the user already has data): creates the new ledger from the file inside one transaction; on success the current ledger becomes **ARCHIVED (read-only)** and the new one active; on any failure nothing changes. Nothing is deleted. Requires an explicit confirmation. (My call, consistent with the no-disappearing-history rule.)
- Importing into an account with no data simply creates a new ledger.
- `ImportRecord` stores the export code and file hash; importing a file already imported shows a **warning**, not a block.
- Bank-statement import (CSV or other mapping) is a different, later feature.
- **Replace precondition**: the preview records the target `ledgerId` and its `lastSeq`; Replace runs only if both still match, under the ledger lock, and is idempotent (a double click cannot archive the freshly imported ledger).
- **Pin or reject by `ruleVersion`**: a file generated with a different posting-rule version is rejected (or imported with that version's rules).
- **Money as text**: amounts and rates are stored as text cells in the workbook and parsed as exact decimals; Excel numeric cells are IEEE doubles, so a numeric money cell that loses precision is rejected. Exported text cells starting with `=`, `+`, `-` or `@` are escaped (formula injection), except plain negative numbers, which cannot be formulas.
- Original `recordedAt` and creator are kept as provenance columns, not as the new ledger's own audit.
- The workbook is a **copy**, not a verifiable backup (IDs change, the hash chain restarts). Real operational backup is the database's (PITR or `pg_dump`), configured at deploy time.
- Reversals are exported as pairs (original and mirror), never netted. The in-file `Journal` check and the file hash detect corruption, not authenticity; the UI says so.
- A documented restatement path for a different functional currency (later): import into a new ledger choosing another functional currency, with re-valuation, clearly flagged as restated.

## 13. MVP and roadmap

| Phase | Scope |
|---|---|
| P0 Foundations | Next 16 docs review, version alignment, schema and migrations with immutability triggers, domain layer (money, rates, posting rules) test-first, Clerk auth, ledger creation with functional currency |
| P1 MVP core | Accounts and categories, operations (income, expense, transfer, conversion, opening balance, adjustment), reversal and `CorrectOperation`, manual rates, display currency, **cost-flow lots (FIFO) and realized FX**, balance assertions, reports with net worth bridge, journal viewer, audit and integrity check |
| P1.1 Excel | Template download, export, import (preview and replace), import records |
| P2 | Loans and contacts, recurring and pending operations, budgets and savings goals, attachments, reconciliation, automatic rate fetch |
| P3 | Alternative cost-flow methods, investments and crypto portfolios, in-kind network fees as disposals, transfers in transit, cards |
| P4 | Bank/exchange integrations, shared-ledger collaboration, inflation-adjusted view, advanced reports |

## 14. Calls I made (the user has not decided these)

PostgreSQL; `numeric(38,18)`; account/category unification (category = INCOME/EXPENSE account); per-member display currency; local keys in Excel and journal verification on import; reversal dated today by default (accountant review); "Replace" archives instead of deleting; wrapper components over HeroUI; global `components/` at repo root; cash-basis interest in the MVP; unrealized FX reported, not posted; hash-chained audit log; rates require a source and are append-only. Adopted from the banking-consistency review (the accountant must still confirm the accounting ones): FX Clearing accounts for per-currency balancing, derived reversal state instead of a stored status, `lockedThrough` period lock in the MVP, half-even rounding with a Rounding account, idempotency keys and per-ledger locking, composite tenant FKs, DB roles with INSERT/SELECT only.

## 15. Accountant review: outcomes and what still needs a human professional

Outcome of the accountant-role review (round 1, merged above):
1. The "FX Difference" residual against a reference rate was rejected: it mixed spread, realized gain and rate-source effects. Replaced by carrying-cost crediting plus Realized FX Gain/Loss (R20).
2. Reversal dating: current date by default, backdating only into an open period, `lockedThrough` in the MVP (R12).
3. Unrealized FX: report-only in the MVP, with the net worth bridge. An optional month-end revaluation (auto-reversed) may come later. Crypto and stablecoins stay report-only.
4. Cost flow: FIFO lots are in the MVP (**decided by the user, 2026-12-22**; weighted average per currency was the rejected simpler alternative). One method per ledger, never changed retroactively.
5. Loan interest: cash basis in the MVP; optional accrued-interest memo later; foreign-currency principal remeasured as unrealized only.
6. Default USD/ARS source: value at the actual executed rate; for net worth use one explicit default source (MEP or the rate actually used to convert), bid side, never mixed within one report; the official rate as a secondary source.
7. Stablecoins: own market rate by default; any parity assumption is an explicit rate row flagged `ASSUMED`. Never hard-coded 1:1.

Still for a **human** accountant / tax professional before real money is trusted to it (the reviewer role could not verify these):
- Argentine tax treatment of crypto and currency-exchange gains, and whether FIFO is the required cost-flow method.
- Tax treatment of loan interest received.
- Which rates apply for tax filings under the regime in force.
- Monetary-item status of crypto and stablecoins for remeasurement purposes.
- Confirmation of the worked conversion example in section 8.

## 16. Review plan

Before approval, two independent reviewers read this document: (1) a **banking-consistency reviewer** (how real banking and payment systems guarantee consistency: ledgers, idempotency, balances, reconciliation, settlement, failure handling) and (2) the **accountant/auditor (contador)** (classification, double-entry correctness, FX treatment, audit trail fidelity). Round 1 (2026-12-22) is done and its findings are merged in sections 5 to 15. A human accountant should still validate sections 8 and 15 before real money is trusted to the system.
