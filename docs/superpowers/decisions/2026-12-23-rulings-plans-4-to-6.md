# Rulings and deferred minors, plans 4 to 6

Decisions taken while executing the plans without asking, and review findings deliberately left for later. Extracted verbatim from the execution ledgers. Format of a ruling: what was decided, why, and what it costs if wrong.

## Plan 4: read side and API

### Rulings (27)

- - A1 produces AccountInfo/accounts.info() / operations.all() / rates.all() / members.list+displayCurrency; consumed by C1/C2 and B-tasks. Domain cannot import application types: Ruling: B tasks define a structural `ReportAccount` in server/domain/reports (id,name,kind,currency?,status,isSystem,parentId?,subtype,systemKey?); application `AccountInfo` is structurally compatible — domain stays pure — cost if wrong: two near-identical types.
- Task A1: Ruling: new LedgerMode "member" — a VIEWER must be able to set their own display currency (plan decision) but UnitOfWork refuses VIEWER writes; member mode checks membership only, takes no ledger lock, and is meant solely for members.setDisplayCurrency (column grant on ledger_member.displayCurrencyId already exists) — cost if wrong: a future writer could misuse member mode; contract test pins VIEWER still cannot bumpSeq.
- Task B3: Ruling: cash flow = per-entry net of non-system ASSET functional postings (positive inflow, negative outflow) — a transfer or an own-account conversion nets ~0 so it is not cash flow — an entry mixing cash with a liability payment counts only its asset side
- Task B5: Ruling: equityAndOpening = EQUITY accounts + functional residue of system ASSET/LIABILITY accounts (FX clearing) — the book identity only closes exactly if clearing residue sits on the equity side — a user may see clearing residue labelled as equity/opening
- Task B5: Ruling: integrity check cannot split realized FX (domain Account has no systemKey) so it folds FX into income/expenses; identity is equivalent — no loss of strength
- Task B5: Ruling: `reconciles` is the exact functional-currency identity in both currencies; in a display currency the translation difference is the labelled residual — display reconciliation is by construction, the functional one is the real check
- Task C1: Ruling: an unknown ledger id surfaces as NotAMemberError, not LedgerNotFoundError — the UnitOfWork checks membership first (nobody is a member of a ledger that does not exist) and that also avoids leaking which ledger ids exist — a caller cannot distinguish missing from forbidden (intentional)
- Task C1: Ruling: read use cases take JS Date for asOf/recordedUpTo (z.date()) and the tRPC layer converts ISO strings — keeps use-case inputs the same style as write use cases
- Task C2: Ruling: getLedgerOverview.currencies has {code, kind, scale} without a display name — the Currency type and store port carry no name, adding one would need a schema change — the UI shows codes
- Task D1: Ruling: id collision (same ledger or another) is translated in the stores (Prisma: SQLSTATE 23505 on a *_pkey constraint; memory: id taken in any ledger) so the use case only decides replay-vs-conflict inside its own ledger — a cross-ledger insert cannot be read under RLS, so only the store can tell
- Task D1: Ruling: the ten-concurrent-same-id DB-tier test from the brief was not written — it needs tier 2 (real Postgres concurrency, TEST_DATABASE_URL) which this environment lacks — the primary key guarantees one row, the losers get IdempotencyConflictError/replay
- Task D2: Ruling: PostCommand account ids are checked as UUID by requireUuidAccountIds at postOperation/correctOperation, not inside parsePostCommand — the planner/context tests use readable ids (bank-usdc) from the domain fixtures and the check only matters where ids reach the database — a caller of parsePostCommand alone gets no UUID check
- Task D2: Ruling: system key FEES_AND_TAXES kept; only the account name became "Fees" and a new TAXES key was added — the key is stored data, renaming it needs a data migration for no gain — a ledger created before this change keeps the old name "Fees and Taxes" and has no Taxes account (no such ledgers exist yet)
- Task D2: Ruling: with redateIfLocked the payload stored is the redated command; a retry after the lock moved again sees a different payload and gets IdempotencyConflictError — redating is deterministic for one lock date, which covers every realistic retry — rare conflict instead of a silent double post
- Task D2: Ruling: ledgerId in read use cases is now z.uuid() too (same malformed-id-as-500 hazard as operation/account ids)
- Task E1: Ruling: Context exposes getDeps() (a function) not deps — a getter or eager field would resolve DATABASE_URL on every request, even unauthenticated ones, and tRPC spreads ctx when middleware adds to it
- Task E1: Ruling: no superjson transformer — every DTO is JSON-safe by construction (strings, no Date/Decimal), so a transformer would only add a dependency
- Task E1: Ruling: errorFormatter adds data.appCode (the stable application/domain code) so the UI can branch on it without parsing messages
- Task E2: Ruling: system currency catalog promoted to server/application/system-currencies.ts (with names) and the memory store now imports it (still name-free in LedgerTx); seed-currencies.db.test.ts asserts the DB seed equals it — ledger.systemCurrencies needs a list without a ledger and the port has none
- Task E2: Ruling: operation.post/correct take z.record(string, unknown) for the command and the use case validates the shape — exporting the strict transforming schema would make the use case re-parse already-transformed Dates; the cost is that the generated client type of a command is loose (the UI builds commands with its own types)
- Task E2: Ruling: report.bridge test asserts reconciles true / complete false past the one-week rate age — valuing USDC at a 22-day-old rate would be silent staleness (R5)
- Ruling: E3 DELETE on the tRPC route answers 415 (tRPC behaviour), not 405 — no procedure runs either way — test asserts 415 — none
- Ruling: E3 proxy.ts leaves /api to the route (JSON 401 instead of a sign-in redirect); procedures stay guarded by protectedProcedure — a fetch cannot follow a redirect page — none, defence is per procedure
- Ruling: E3 ClerkProvider wrapped in Suspense in the root layout (Cache Components forbids request-header reads outside it); next build passes without Clerk keys — cost: dynamic shell for every page
- Ruling: E3 handler logic lives in server/api/http.ts (testable with an injected resolveUserId); only app/api/trpc route imports Clerk — keeps server/api free of Next
- Final: Ruling: realized FX of a conversion stays an inflow/outflow in cash flow — decision 7 read literally; showing it separately is a product call — cash-flow gross columns include FX gain on conversions
- Final: Ruling: bridge process note — implementation edited before the new tests; reverted to the old file to watch both new tests fail, then restored — none

### Deferred minors (9)

- decimal input is unbounded (>20 integer digits overflows numeric(38,18) and answers 500); bound positiveDecimal
- uppercase UUIDs are accepted but the DB lowercases them (statement not found, replay becomes conflict); lowercase in one shared schema
- a rate with more than 18 decimals is rounded on storage so a replay compares unequal; reject more than 18 decimals
- to=9999-12-31 makes the bridge throw a plain Error (500); cap the year in localDate
- statement without `to` closes including future-dated entries, can differ from getBalances; document or split
- rate createdAt uses the app clock while operation.recordedAt uses the DB clock; stamp both from the DB
- React Query cache is not keyed by user; clear it when the Clerk user changes
- proxy.ts does not pass signInUrl/signUpUrl; relies on NEXT_PUBLIC_CLERK_SIGN_IN_URL (documented in the README section only)
- reconciles in the display bridge is the functional identity only, UI must not present it as report verified

### Review outcome

- Final review: opus reviewer, whole branch (e764680..ddd61b2); 0 Critical, 5 Important, 7 Minor
- Final: fixed database/concurrency messages reaching the client — errors.test.ts (STORE_CONSTRAINT, CONCURRENCY) RED→GREEN, suite 604/604
- Final: fixed recordedUpTo without asOf not reproducing the report — reports-read.test.ts foreign-currency case RED→GREEN
- Final: fixed bridge inventing an unrealized FX loss for unvalued holdings (null + reconciles false) — bridge.test.ts RED→GREEN
- Final: fixed bridge of a running period closing at its last day instead of now (closingAt, future entries out) — bridge.test.ts RED→GREEN; routers.db.test.ts expectation updated, 13/13
- Final: fixed cash flow counting reversals as the opposite flow — flows.test.ts (expense + income reversal) RED→GREEN
- Final: test:db full run 1: 1 failure in routers.db.test (SQLSTATE 25001 SET TRANSACTION before any query) — file passes alone 3/3 and in run 2; run 2: roles-rls suite failed on the known prisma migrate flake (bind message parameters), everything else passed (232 passed). Both look like embedded single-connection server interleaving, not product bugs; tier 2 on a real Postgres still never run

## Plan 5: UI

### Rulings (84)

- Task A1: Ruling: jest-dom pinned to ^7 — v8 peers on vitest 5 and this repo is on 4 — upgrade together with vitest later
- Task A1: Ruling: kept PostCSS (plan) although the Next 16.5 docs now recommend @tailwindcss/turbopack for Turbopack — PostCSS works with both bundlers and next build compiles it — cost if wrong: a slightly slower CSS build
- Task A1: Ruling: added tailwindcss + tailwind-variants as direct deps (heroui skill install list) — they were only transitive — none
- Task A1: Ruling: import rule covers @heroui/* everywhere except root components/ui (not only app/ and components/) — lib/ must not bypass the wrapper — none
- Task A1: Ruling: npm test = test:unit + test:ui, so the hook ("npm test") runs both without editing .husky/pre-commit; the unit tier now also picks up *.test.ts in lib/components/app — cost: npm test -- <file> only filters the ui tier
- Task A1: Ruling: eslint ignores git-ignored agent folders (.agents, .claude, .cursor, .devin, .github/modernize) — "npx eslint ." failed on third-party code there — none
- Task A1: Ruling: the boilerplate global reset was removed from globals.css — unlayered "* {margin:0}" beats every Tailwind utility — the create-next-app home page looks slightly different until B1 replaces it
- Task A2: Ruling: Table renders a native <table> with HeroUI's classes instead of HeroUI's Table.Content — RAC renders role=grid and drops `scope`, the plan asks for scoped headers, and these tables are read-only — cost if wrong: no built-in sorting/selection/column resize
- Task A2: Ruling: Badge wraps HeroUI's Chip — HeroUI v3 "Badge" is a counter anchored to an avatar, Chip is the status label — none
- Task A2: Ruling: Button gained disabledReason (aria-disabled, focusable, tooltip, never presses or submits) — a natively disabled button cannot be focused, so decision 5's "disabled with a tooltip" would be unreachable by keyboard — B/C tasks must pass disabledReason, not isDisabled, for VIEWER/archived
- Task A2: Ruling: error toasts stay until dismissed, success toasts last 6 s — HeroUI's default is 4 s for both, too short to read a rejection — error toasts pile up if ignored
- Task A3: Ruling: useCurrentLedger reads a context filled by LedgerBoundary (rendered by /l/[ledgerId]/layout.tsx, which queries ledger.overview) so pages never handle "no ledger yet" — cost if wrong: hook throws outside /l/[ledgerId]
- Task A3: Ruling: useCurrentLedger also returns displayCurrency, currencies and readOnlyReason — MoneyField needs the scale, Button.disabledReason needs the sentence — none
- Task A3: Ruling: "Reports" is a nav group with the five report links — decision 2 defines no /reports page — none
- Task A3: Ruling: switching ledger keeps the section (/l/A/journal → /l/B/journal), drops the query string, and marks ledger-scoped queries stale with refetchType none — refetching would reload the ledger being left — none
- Task A3: Ruling: FORBIDDEN, NOT_FOUND and BAD_REQUEST on ledger.overview show one message — the API deliberately does not reveal which ledger ids exist — none
- Task A3: Ruling: added a bare app/(app)/l/[ledgerId]/page.tsx (h1 only) — without a page the layout is not a route and next build never compiles the shell or icons — C1 replaces it
- Task A3: Ruling: added components/ErrorState (in the plan's file structure, no task named it) and lib/testing (renderWithApi: real tRPC + React Query, fake link) for container tests
- Task A4: Ruling: formatDecimal keeps non-zero digits beyond the scale instead of cutting them, throws on non-plain input and never signs zero — a hidden digit or a "+0.00" would be a wrong figure — an over-precise server value looks longer than its column
- Task A4: Ruling: parseAmountInput refuses every comma (NOT_A_NUMBER), accepts ".5" and "5.", and counts trailing zeros as decimals ("1.500" at scale 2 is TOO_MANY_DECIMALS); "0" parses — zero has no reason in the interface, so B3 forms must reject it themselves (R7)
- Task A4: Ruling: useIdempotencyKey returns { key, reset } — the plan types it as string but also asks for reset() — none
- Task A4: Ruling: useForm owns the key and passes it as onSubmit(output, { idempotencyKey }); it resets only after onSubmit resolves — the plan's test wants useForm to keep/reset the key — B tasks must await the mutation inside onSubmit (mutateAsync), not fire and forget
- Task A4: Ruling: toInstant uses temporal-polyfill (already a dependency): skipped DST time moves forward, repeated time takes the first — cost if wrong: one hour, same local day
- Task A4: Ruling: DateTimeField is a fieldset with native date and time inputs, value { date, time } — keeps local text until toInstant — no HeroUI calendar popover
- Task B1: Ruling: "/" opens the first ledger by name among those in use, and an archived one only when there is no other — landing on a read-only ledger is never what was meant — none
- Task B1: Ruling: the API's Zod schemas are not imported at runtime (decision 4): server/application/commands.ts reaches server/domain/index.ts, which imports node:crypto, so it cannot enter the client bundle, and its messages are written for programmers — forms use lib/forms/checker.ts (formSchema, a Zod transform) and B3 tests every built command against the real schema — cost if wrong: a rule changed on the server shows as a rejection instead of a field error
- Task B1: Ruling: lib/forms/errors.ts rewrites the rejections whose own message carries ids or machine dates (LOT_IN_USE, RATE_*, PERIOD_LOCKED, ACCOUNT_CLOSED, ...) and strips "field.path: " from VALIDATION messages; the rest stays verbatim — none
- Task B1: Ruling: useForm gained resetOnSuccess and errorCode — pages stay mounted after navigation, and B3 must react to RATE_STALE/RATE_NOT_FOUND — none
- Task B1: Ruling: useForm's idempotency key doubles as the client id (ledgerId, accountId, rateId) — one key per intended write, already tested to survive a failure and change after success — none
- Task B1: Ruling: added components/Form (frame, error, submit; ignores every submit route when read-only, Enter included), components/PageHeader and components/QueryState (loading/error/data) — every B and C screen needs them — none
- Task B1: Ruling: LedgerBoundary keys its children by ledger id — with the next ledger already cached nothing would unmount, and a draft would cross ledgers — none
- Task B2: Ruling: the account form does not offer EQUITY — no operation of the UI posts to it and Opening Balances is seeded — cost if wrong: such accounts need the API
- Task B2: Ruling: a category is created with subtype CUSTOM — the API requires a subtype and spec section 6 makes the category the account itself — none
- Task B2: Ruling: a closed account with an open one inside stays visible — hiding it would hide or misplace the open one — none
- Task B2: Ruling: closing asks no confirmation — it only works on an empty account and can be undone with Reopen — none
- Task B2: Ruling: added lib/ui/dialog.ts (useDialog, closes when the router hides the page), lib/accounts (tree, picker options), lib/ledger/refresh.ts (useRefreshBooks) — B3 to C3 reuse them — none
- Task B3: Ruling: the form lives in root components/OperationForm, not under operations/new — the journal's CorrectDialog (B4) is its second use, and spec section 11 promotes on the second use — none
- Task B3: Ruling: one form engine with the values of every type plus one {Type}Fields component per type, instead of six whole forms (IncomeForm, ...) — date, description, rate rescue, key and submit are identical — none
- Task B3: Ruling: income and expense offer a single category line and no deductions (spec R22 allows it for the MVP) — split operations need the API
- Task B3: Ruling: Fees, Taxes and Interest Income can be chosen as categories, the other system accounts cannot — spec section 8 calls them usable in the MVP; the rest are written by the posting rules — none
- Task B3: Ruling: the rate rescue and the override appear only after RATE_STALE/RATE_NOT_FOUND, and an override is remembered with its currency and dropped if the account changes to another one — a USD rate must never value EUR — none
- Task B3: Ruling: a conversion between two foreign currencies has an optional "What it was worth" (executedFunctional) — without it the server uses the table rate of the currency given up — none
- Task B3: Ruling: on IDEMPOTENCY_CONFLICT the form links the journal and takes a new key only when the person presses "Record this as another operation" — a silent new key could duplicate — none
- Task B3: Ruling: externalRef and evidenceRef are not offered — the plan does not name them — none
- Task B4: Ruling: CorrectDialog's prefill is rebuilt from the journal's postings, not from the stored payload — operation.journal does not return the payload and server/ is off limits — cost if wrong: a value not visible in the postings is not prefilled; the round trip is tested per type against the form's schema
- Task B4: Ruling: correcting an adjustment or an operation with its own rate asks for that reason again, and externalRef/evidenceRef are dropped — the journal does not return them — cost: a correction loses references recorded through the API
- Task B4: Ruling: operations with several category lines or deductions are not correctable in the UI, the dialog says to reverse and record again — the form holds one line — none
- Task B4: Ruling: "Reversed" is derived from the reversals loaded; with an end-date filter the days after it are read as well and the actions wait for them — the journal has no reversed flag — cost: extra requests for old ranges
- Task B4: Ruling: QueryState shows submitErrorMessage(error) instead of the raw message — same plain wording as forms — none
- Task B5: Ruling: the add-rate form opens from the URL (addRatePath) and closing it replaces the URL — the operation form's rescue link lands there — none
- Task B5: Ruling: a correction takes pair and source from the rate it supersedes and only rates in force are offered — the API refuses anything else — none
- Task B5: Ruling: a rate added by hand is always sourceType MANUAL, its source defaults to the ledger's defaultRateSource and the form says only that one values operations — none
- Task B5: Ruling: a rate for a moment already taken is refused in the form — the API's message talks about supersedesId — cost: retrying after a lost reply says the rate exists instead of replaying
- Task B5: Ruling: MoneyField/parseAmountInput/checker gained a signed variant — a debt or overdraft is declared negative — none
- Task B5: Ruling: a balance cannot be declared for a future moment — it was observed; the API would accept it — none
- Task B5: Ruling: the integrity check runs on request and after a declaration, never on visit, and its time is shown — it reads the whole ledger — none
- Task C1: Ruling: BalancesTable shows only the user's own asset and liability accounts — a category's native balance mixes currencies and clearing accounts only square the books; the statement report shows both — cost if wrong: they are one page further away
- Task C1: Ruling: the functional equivalent is titled "Book value" with a note that net worth uses the latest rates — it is the carrying cost, so the two totals can differ — none
- Task C1: Ruling: no subtotal per kind — the API gives none and the client does no decimal arithmetic — none
- Task C1: Ruling: IncompleteBanner, ReportBasis and LedgerAmount were created in root components/ — C2 is their second use; Movements (B4) now uses LedgerAmount, and KIND_HEADINGS moved to lib/accounts/labels.ts — none
- Task C1: Ruling: the banner lists 10 lines and a "Show all" button — an income report has one line per posting — none
- Task C1: Ruling: first steps are shown only to who can write; a viewer or an archived ledger gets a plain "nothing recorded" — they cannot follow them — none
- Task C2: Ruling: the toolbar has a draft and an "Update report" button, and only that writes the URL (router.push, so Back works) — a date input reports years like 0002 while it is typed, and each would ask for a report of 24,000 months — one more click
- Task C2: Ruling: applying writes every option to the URL, defaults included; a report opened without a query keeps the reader's own defaults (this year up to today, own display currency) and writes nothing — a link copied before pressing the button follows the reader's date and currency
- Task C2: Ruling: what makes no sense in a link takes its default instead of an error, and dates before 1900 are refused — none
- Task C2: Ruling: net worth has one "As of" day (query name "to"), empty meaning now, instead of a range; the statement has an optional start and an account; cash flow has no currency because the API only gives the functional one — none
- Task C2: Ruling: "as recorded on" a day means its last millisecond in the ledger's timezone — none
- Task C2: Ruling: a bridge with reconciles=false and an unrealized figure is an error without any number; with a null unrealized figure it is "could not be checked" — the API answers false for both. In another display currency, a broken identity plus a missing conversion rate is indistinguishable and shows as "could not be checked" — cost if wrong: no false claim, only a softer one
- Task C2: Ruling: the bridge's unvalued lines do not say into which currency the rate was missing, so the banner names and offers both pairs — cost: one of the two links may be unneeded
- Task C2: Ruling: a category or month that misses a value is marked Incomplete and an absent month reads "Not valued", never 0.00 — none
- Task C2: Ruling: the statement of a category shows only functional amounts — its native amounts add different currencies up — none
- Task C2: Ruling: moved rateText to lib/format and OPERATION_LABELS/typeLabel to lib/operations (second use); added root ReportPage, PartialLabel and MonthTable — none
- Task C3: Ruling: display currency has a Save button and no "clear" choice — overview returns the functional currency when none is saved, so the two cannot be told apart; choosing it has the same effect — none
- Task C3: Ruling: an EDITOR may lock a period (the API allows it) but not reopen or archive; the reason is also written next to the button, not only in its tooltip — none
- Task C3: Ruling: reopening keeps a lock at an earlier day, it cannot remove the lock — the API takes a date — choose a day before the first operation to unlock everything
- Task C3: Ruling: reopening and archiving live in dialogs that close when the page is left; the ledger name must match exactly, case included — none
- Task C3: Ruling: a failed check hides the previous result on the audit page — an old "No findings" next to an error would mislead — none
- Task C3: Ruling: findingText moved to lib/integrity (second use) with a label per code; an entry is shown by its id because the API cannot look an entry up — none
- Final states pass: Ruling: every page has its own browser title (template "%s | OhMyGold"), pinned by app/titles.test.ts — thirteen pages shared one title — none
- Final states pass: Ruling: a Card title is an h2, HeroUI makes it an h3 — it sits directly under the page's h1 — a card nested in a section would need a level prop
- Final states pass: Ruling: a new ledger's Accounts page keeps the system accounts and adds a notice; Balance assertions shows a link to create an account instead of an unusable form — none
- Final README: Ruling: migrations run with the owner's DATABASE_URL set in the shell, the app uses ohmygold_app in .env.local — server/db/README.md keeps the two roles apart — none
- Final: Ruling: the provider makes a new QueryClient and remounts the tree on a user change instead of calling clear() — a mounted query keeps its old data after clear(), and routes hidden by <Activity> keep data and drafts — cost if wrong: pages (sign-in included) start over once when the user changes
- Final: Ruling: a value stated in the original is no longer prefilled either (the old round-trip case for it now expects it absent and offered as bookedValue) — the journal marks both cases EXECUTED — cost if wrong: who stated a value and does not press "Use the original value" gets the table rate

### Deferred minors (8)

- zero totals can show 0.00 next to an Incomplete badge in CategoryTable/MonthTable/NetWorthTable/NetWorthCard when nothing could be valued; use Not valued
- the When field of the operation form goes stale on a kept-mounted route (yesterday / before a newly added rate)
- same-minute re-recording after a reversal is refused (LOT_ACTIVITY_OUT_OF_ORDER) because the form truncates to the minute
- ledger form dead end after a lost reply plus an edit (IDEMPOTENCY_CONFLICT until reload)
- the add-rate link from the correction dialog discards the draft
- failed validation is not announced to screen readers (focus first invalid field / live region)
- NewOperationScreen.ui.test asserts absence of text that no component contains (cannot fail)
- operation.journal should return payload/reason/refs/reversed-by; no endpoint lists assertions, audit trail or one entry; bridge lacks basis; net worth lines lack rate date; overview cannot tell an unset display currency (API gaps)

### Review outcome

- Final review: opus reviewer, whole branch (1cf7693..e7aa750); 0 Critical, 4 Important, 7 Minor; nothing viewed in a browser
- Final: fixed query cache survives user change — lib/trpc/provider.ui.test "forgets what it cached when the user signs out / is replaced by another", QueryState.ui.test "stops showing cached data once the server answers ...", LedgerBoundary.ui.test "closes an open ledger when a refresh answers ..." RED→GREEN, suite 1100/1100
- Final: fixed wrong cost basis when correcting a foreign-to-foreign conversion — CorrectDialog/utils.test "gives back the command of: conversion between two foreign currencies valued from the table", JournalScreen.ui.test "leaves its value empty and sends none ..." and "states the original value when asked to" RED→GREEN, suite 1103/1103
- Final: fixed five-digit year crashes the journal — JournalScreen.ui.test "survives a year still being typed (0002-01-01 / 20266-01-01) without applying it" and "offers only years of four digits", app/(app)/error.ui.test RED→GREEN, suite 1107/1107
- Final: fixed bridge shows 0.00 for unvalued flows with no mark — BridgeScreen.ui.test "marks what a flow without a value is missing from, and does not call that verified" RED→GREEN, suite 1108/1108

## Plan 6: Excel import and export

### Rulings (69)

- Task A1: Ruling: `System` is one column holding the system key (blank = ordinary account) — the plan says "(flag, systemKey)" and a second flag column could contradict the key — cost if wrong: one more column
- Task A1: Ruling: Currencies has Code, Kind, Scale and no Name — the application's Currency port has no name, so an export could not fill it — cost: add the name to the port and the sheet later
- Task A1: Ruling: OperationRow.payload is the parsed JSON object, not JSON text — the model is format-neutral; only the writer/reader turn it into text — none
- Task A1: Ruling: escapeCell also escapes text that already looks escaped ('=1 → ''=1) and leaves other leading quotes ('tis) alone — the only way to be an exact inverse without mangling hand-typed quotes — none
- Task A1: Ruling: extra exports beyond the plan: SHEET_NAMES, EXAMPLE_PREFIX, assignKeys, mapAccountRefs (ids<->keys in a command, for export and import) — none
- Task A1: Ruling: architecture test now has an allow list for application production files (domain, application, zod, node:*), besides the deny list — a deny list would let e.g. jszip in — none
- Task B1: Ruling: Journal has one row per account AND currency (not per account) — INCOME/EXPENSE/EQUITY accounts take any currency, so one native total would add ARS to USDC; the sums per account still equal computeBalances — C2 must compare by (AccountKey, Currency)
- Task B1: Ruling: a conversion between two foreign currencies exports `executedFunctional` instead of a rate — the spot rate is not stored on its postings, only the executed value is, and that value is what fixes the entry — none
- Task B1: Ruling: table rates become `rateOverrides` with reason "Exported rate from <source>, effective <instant>" — the command has no other explicit-rate field; a copy's postings therefore say USER_OVERRIDE and keep the source only in the reason — none
- Task B1: Ruling: operation order is entry `seq`, not operations.all() order — a correction and its reversal share one recordedAt — none
- Task B1: Ruling: OriginalRecordedAt/CreatedBy are filled for every operation; a REVERSAL payload always carries its explicit date — otherwise a copy would redate it to "now" — none
- Task B2: Ruling: the WorkbookData<->text-rows mapping lives in server/application/workbook/rows.ts, not in the adapter — it is format-neutral, so swapping exceljs touches bytes only — one extra file
- Task B2: Ruling: the Instructions text is a constant (application/workbook/instructions.ts) the writer always adds — WorkbookData as planned has no field for it, and exports must say "copy, not a backup" too — none
- Task B2: Ruling: template example rows have keys starting with EXAMPLE and the reader REFUSES them — ignoring them would silently drop a row somebody edited in place — cost: the user must delete them first (the message says so)
- Task B2: Ruling: in the template, the currency catalog and the system accounts are real rows, not examples; Tags has no example — dropdowns, Fees/Taxes and the Journal check need them — a hand-made file still has to fill the Journal, Opening Balances included
- Task B2: Ruling: the template's FunctionalCurrency and Timezone are blank — a default would be a silent guess about the books — the reader asks for them
- Task B2: Ruling: buildTemplate takes optional { exportCode, exportedAt } (fresh by default) — tests need determinism — none
- Task B2: Ruling: every cell is text, Scale/versions/seq included; negative amounts are escaped too ('-5) as the plan's global rule says — slightly odd to look at in Excel — none
- Task B2: Ruling: the writer refuses what the reader would refuse (row, cell length and file size caps) — a silent un-importable copy is worse — a ledger past 20,000 operations cannot be exported until the caps are raised
- Task B2: Ruling: `template: true` only opens the file on Instructions and extends the currency dropdown; dropdowns are in exports too — same format by spec — none
- Task B3: Ruling: exceljs never sees the upload. A small own ZIP reader (server/infrastructure/excel/zip.ts, node:zlib) checks and inflates it, and exceljs gets a clean package with only <sheetData> and the shared strings — exceljs inflates everything first and expands merges, defined names and validations cell by cell, so a few bytes could exhaust the server; jszip has no size ceiling — cost: about 300 lines of ZIP/XML scanning to maintain
- Task B3: Ruling: numeric cells are judged on the text in the XML, not on exceljs's double: plain decimal, at most 15 digits, and the double must equal it exactly (1200 and 0.5 pass, 0.1 fails) — "100.00000000000000001" reads as 100 in exceljs — a hand-typed 0.1 must be entered as text (columns are pre-formatted as text)
- Task B3: Ruling: extra caps beyond the plan: 64 MiB decompressed, 200 archive entries, 500,000 cells, 100 columns, 32,767 characters per cell, 5,000,000 XML tags, 200 listed issues — the plan leaves the decompressed cap open — raise them in limits.ts / xml.ts
- Task B3: Ruling: row parsing and validation live in application/workbook/parse-rows.ts (parseRows), the reader only turns bytes into cells — format-neutral and testable without files — none
- Task B3: Ruling: issue.column is the header name, or the column letter when the cell has no known header; file-level issues use sheet "File" — with the row it names the cell — D2's table needs nothing extra
- Task B3: Ruling: unknown local keys, unknown currencies, rule version, missing rates and reversal chains are NOT checked by the reader — the plan gives them to C2 — none
- Task B3: Ruling: hyperlinks are read as their text (Excel creates them by itself); external workbook links, data connections, embedded objects and macros refuse the file — none
- Task B3: Ruling: Tags rows are ignored on read, but a formula in any sheet, Tags and Instructions included, is an error — "a cell that holds a formula is an import error" — none
- Task C1: Ruling: CONTRACT CHANGE — migration 20261223T1035_import_lookup adds policy member_imports (SELECT import_record rows of any ledger the user is a member of) and an index on fileHash. The old policy only showed the scope's ledger, and a preview runs in the scope of a ledger that does not exist yet, so "already imported" could never fire. Table and trigger matrix unchanged; README matrix row added — cost if wrong: one extra read policy
- Task C1: Ruling: a dry run ends with SET CONSTRAINTS ALL IMMEDIATE before rolling back — deferred triggers would otherwise wait for a COMMIT that never comes and a preview could pass what the import fails — none
- Task C1: Ruling: extra port fields NewLedger.sourceExportCode and LedgerRecord.sourceExportCode, covered by the contract — C2 needs to store it — none
- Task C2: Ruling: PLAN DEFECT, FORMAT ADDITION — optional Operations column LotOrder (place of the lots each operation created). FIFO breaks ties between lots acquired at one instant by random lot id, so without it a legitimate export with such ties replays other costs and is refused by its own Journal check (proved by disabling it). The importer mints lot ids that sort by that place (UUIDv8). Layout version stays 1, unreleased — cost if wrong: drop one column
- Task C2: Ruling: the replay reads accounts, currencies, lots and last lot activity from memory (replay-store.ts, checked against the store after every entry in a test) — lots.lastActivity was quadratic inside one uncommitted transaction (140 ms per call at 400 operations) — none for ordinary posting, which is unchanged
- Task C2: Ruling: during a replay the rate table answers nothing: an operation without an explicit rate is refused, even if the Rates sheet has one — "the file's explicit rates" — hand-made files must fill rateOverrides
- Task C2: Ruling: currencies outside the system catalog, or with another kind or scale, are refused — nothing can create custom currencies today — revisit when it can
- Task C2: Ruling: Journal compared per (account, currency), a missing row counts as zero; an account the file has no row for (FX clearing) is named by its system key — none
- Task C2: Ruling: static problems are all listed (up to 200); a refusal by the posting rules stops at the first operation, since the rest builds on it — users fix those one by one
- Task C2: Ruling: a CLOSED account that still holds a balance is refused; accounts are closed after the replay — same rule as closing by hand
- Task C2: Ruling: postInTx/reverseInTx take provenance (original) apart from supersedes, and postInTx an optional lotIds — imported operations keep who first recorded them — none
- Task C2: Ruling: preview with replaceLedgerId needs OWNER of an active ledger (Forbidden / LedgerArchived otherwise) — better than previewing something that will be refused — none
- Task C2: Ruling: summary.operations excludes reversals; entries is what the replay posted, 0 when refused — none
- Task C2: Ruling: test harness waits at most 15 s for the embedded server to close — it flushes a statement log one by one, over 2 minutes after a large test — none, the database is in memory
- Task C3: Ruling: import and archive are two transactions, as the plan says; a retry with the same ledgerId resumes at the archive — none
- Task C3: Ruling: the old ledger is checked (OWNER, not archived) before importing, so a call that can never replace creates nothing — a retry after somebody else archived the old ledger therefore gets LedgerArchived instead of replaced: false
- Task C3: Ruling: one audit row LEDGER_REPLACED on the old ledger (no extra LEDGER_ARCHIVED), with replacedBy and fileHash; replacedBy is how a retry recognises its own work — none
- Task C4: Ruling: the round-trip suite also runs importAndReplace on the database (first call and repeat) — C3 has in-memory tests only in the plan — none
- Task D1: Ruling: 5,000 operations per HTTP import and preview (MAX_OPERATIONS in server/api/workbook-http.ts), 422 with the count, checked before the replay; maxDuration = 300 on both routes — measured 24 ms per operation, so about 2 minutes at the cap and 8 at the file's 20,000 — cost if wrong: a larger ledger can be exported but not imported through the app until import runs as a background job; a slow database could still pass 300 s, which rolls back and can be retried with the same id
- Task D1: Ruling: a killed or lost import is retried with the same ledgerId: the advisory lock makes the retry wait and replay — none
- Task D1: Ruling: the handlers live in server/api/workbook-http.ts and get the xlsx adapter through composition.getWorkbookFiles(), imported lazily so the tRPC route never loads exceljs — the architecture tests hold unchanged — none
- Task D1: Ruling: new port method imports.list() (scope's ledger only) and use case listImports behind workbook.imports.list — byFileHash cannot answer "where did this ledger come from" — no contract change
- Task D1: Ruling: the preview's HTTP body adds functionalCurrency and accountName per balance — a figure without its currency, or an ACC-7, cannot be checked by a person — none
- Task D1: Ruling: expectedLastSeq or confirm without replaceLedgerId is a 400 — a half request to replace must not become a plain import — none
- Task D1: Ruling: an upload whose Sec-Fetch-Site is not same-origin gets 403 — a multipart POST needs no CORS preflight; Clerk's cookies are SameSite=Lax already, this is a second lock — cost: a future API client in a browser on another origin
- Task D1: Ruling: serverExternalPackages: ["exceljs"] — Node loads it as the tests do, instead of a bundled copy nobody ran — none
- Task D2: Ruling: the new ledger's id belongs to the bytes of the file: it survives lost replies, going back and choosing the same file again, and changes with another file or after a known success — so a retry replays and an IDEMPOTENCY_CONFLICT cannot arise from the page — cost: after a page reload the id is gone and only the "already imported" warning protects
- Task D2: Ruling: the file is copied into memory when it is checked and that copy is imported — editing it on disk between the two would import something nobody saw — none
- Task D2: Ruling: importing is off for a VIEWER in the interface only — the server cannot enforce it: an import makes a ledger of the caller's own, which any signed-in user may do — none
- Task D2: Ruling: an archived ledger's page still imports into a new ledger and never offers to replace; an EDITOR sees why they cannot replace — none
- Task D2: Ruling: the replace confirmation stays usable after the ledger turns archived — after a lost reply, sending the same call again is how to learn that it worked — the server decides
- Task D2: Ruling: a report is dropped when the page is left (visited routes stay mounted); a running import goes on and its result is there on return — none
- Task D2: Ruling: downloads use fetch and a blob, not the plain link the Next docs suggest — a refused export would open a page of JSON — none
- Task D2: Ruling: the limits (5 MiB, 5,000 operations) are repeated in lib/workbook/consts.ts and a test pins them to the server's — server modules cannot enter the client bundle — none
- Task D2: Ruling: added root FileField (native input; no wrapper existed), DownloadButton, TemplateCard and CopyNotice (used by both pages), an ImportHistory card fed by workbook.imports.list, a sidebar link and a link to /templates from New ledger; countText moved to lib/format (second use) — none
- Task D2: Ruling: somebody without any ledger must create one before importing — the plan puts the wizard under /l/[ledgerId] — cost: one empty ledger to archive or replace
- Final: Ruling: C1 — budgets: 64 Mi characters over all cells, 16 Mi characters over Payload + LotOrder; the writer keeps to both; the 5,000 cap moved into parseRows as maxOperations, so its message says "at once" instead of "from the browser" — LotOrder turns into objects like Payload does — cost: measured worst case at the cap is about 340 MB of parsed objects per file
- Final: Ruling: I1 — a shared text over 32,767 characters now names sheet "File" instead of its cell — it is refused before the cells are read, and no spreadsheet program can produce it — none
- Final: Ruling: I4 — the guard (1 per user, 3 in all, 429 with Retry-After: 30) counts per process, kept on globalThis because Next may load the module once per route — cost if wrong: with several instances the limits multiply; those deployments need a shared limiter (README)
- Final: Ruling: I4 — the slot is taken after the body has arrived, so slow uploads cannot hold the three slots; bodies stay capped at 5 MiB — cost: a refused user has already uploaded the file
- Final: Ruling: I4 — retrying a lost import while the first one still runs now answers 429 instead of waiting on the advisory lock; the same id still finds the result afterwards — none

### Deferred minors (4)

- replace guard uses lastSeq, which misses account/rate/settings changes on the old ledger (compare audit head seq instead)
- a t="s" cell in a file with no sharedStrings part gives a 500 (TypeError) instead of a 422
- the API accepts a rateOverrides rate with 19 decimals and unbounded reason/line counts, so such an operation exports but cannot be imported or makes the export fail (>32,767 char payload); enforce in commands.ts
- add row counts around the previews in import.db.test.ts and round-trip.db.test.ts to prove the rollback persists nothing

### Review outcome

- Final review: opus reviewer, whole branch (2a26574..e9a4831); 1 Critical, 4 Important, 4 Minor; probes run against the reader
- Final: fixed C1 — "refuses one long text repeated by thousands of cells", "refuses payloads that are too much to parse", "counts the operations and the size of their payloads before parsing any", "refuses to write what the reader would refuse to read" RED (worker out of memory at a 2 GB heap)→GREEN (12,000 rows refused in 0.3 s), suite 1447/1447
- Final: fixed I1 — "joins a formatted text %s once, not once per cell" (3 cases) and "refuses text longer than a cell can hold" RED (10.1 s for 40,000 runs × 19,000 cells)→GREEN (under 0.5 s), suite 1451/1451
- Final: fixed I2 — "refuses a part that stands for more than one sheet, or for a sheet and the shared strings", "counts every reading of an entry against the cap" RED→GREEN, suite 1453/1453
- Final: fixed I3 — "lists what the new ledger will not have, and says to set the lock again", "compares the %s entries of the ledger with the %i of the file, and warns only when the file has fewer" (4 cases), instructions.test.ts (8 cases) RED→GREEN, suite 1466/1466
- Final: fixed I4 — "runs one preview or import per user, and the next once it has ended", "runs a few at a time for everybody" RED (second request waited instead of 429)→GREEN, plus "lets the user try again after a failure" and "does not count an upload that is still arriving" (guards, green from the start), suite 1470/1470
