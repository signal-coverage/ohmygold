# OhMyGold Plan 5: The UI

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A usable MVP interface over the tRPC API of Plan 4: sign in, pick or create a ledger, manage accounts and rates, record and reverse or correct operations, read the journal and every report, and manage settings, the period lock and the integrity check.

**Architecture:** Next 16 App Router. Route files are thin server components that render client containers; containers fetch through the typed tRPC React Query client (`lib/trpc`). Components follow the project's folder convention (spec section 11): one folder per component with `Component.tsx`, `styles.ts`, `consts.ts`, `types.ts`, `hooks.ts`, `utils.ts`, `index.ts`; shared components in the root `components/`, page-local ones in that page's `components/`. HeroUI is wrapped once in `components/ui/`; pages never import `@heroui/react`.

**Tech Stack:** Next 16.5.3 (`cacheComponents` on), React 19.3, HeroUI v3 (`@heroui/react`, `@heroui/styles`), Tailwind v4, tRPC 11 + React Query 5, Clerk, Zod 4, Vitest 4 + jsdom + Testing Library for component tests.

**Spec:** `docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md` (sections 7, 9, 11). Previous plans: 1 to 4 (the API is `server/api/root.ts`, type `AppRouter`).

## Plan series

1 to 4 done. 5. **This plan.** 6. Excel import/export.

## Global Constraints

- Frontend conventions of spec section 11 are binding: folder per component with the separate files above; nothing but rendering and minimal local logic in the `.tsx`; 2+ uses promotes a component to the root `components/`; Tailwind v4 classes live in `styles.ts` as constants or variants; icons are `.svg` files in a shared icons folder, never inline in `.tsx`; global `components/` sits next to `app/`; always reuse an existing own component before creating one.
- Load the `heroui-react`, `react-component-structure` and `vercel:nextjs` skills before the first component, and read `node_modules/next/dist/docs/` (AGENTS.md: Next 16 has breaking changes). Record in the ledger anything that differs from what you remember.
- Money is text end to end. No JS `number` for an amount, ever, including formatting: `formatDecimal` works on the decimal string. Amount inputs are text fields validated against the currency scale; the server remains the authority.
- UI copy, labels, errors and `aria-*` strings are English. Accessible by default: every control has a label, dialogs trap focus, tables have headers, colour is never the only signal (signs and words too).
- Strict TDD for logic (utils, hooks, form validation, containers with a mocked tRPC client). Presentational wrappers get a render test; no snapshot tests.
- The agent has no Clerk keys and no database in the browser: verification is `npm test` (including the jsdom tier), `npx tsc --noEmit`, `npx eslint .`, and `next build`. A manual run needs `DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` from the user; list the exact steps in `README.md`. Never read `.env*`, never add an auth bypass.
- Conventional commits, no AI attribution lines. Run from `cd "C:/Users/Nico/Desktop/ohmygold"`. `server/` is untouched by this plan except for type re-exports.

## Decisions this plan makes (flag them in review)

1. **Client-side data fetching.** Pages are server component shells; data comes from tRPC hooks in client containers with `Suspense` boundaries and explicit loading, empty and error states. No server actions, no RSC data fetching (keeps one auth and error path, works with `cacheComponents`).
2. **Routes.** `/` (redirects), `/ledgers/new`, `/l/[ledgerId]` (dashboard), `/l/[ledgerId]/accounts`, `/operations/new`, `/journal`, `/rates`, `/assertions`, `/reports/{net-worth,income-expense,cash-flow,statement,bridge}`, `/settings`, `/audit`. The current ledger is the URL segment, so every link is shareable and there is no hidden state.
3. **No charts in the MVP.** Reports are tables with totals, bases and warnings; a chart library is a later decision.
4. **Forms** use a small own `useForm` hook plus the Zod schemas already used by the API (re-exported, not duplicated). No form library.
5. **Roles in the UI.** VIEWER sees every read screen; every write control is disabled with an explanatory tooltip, and the server still enforces it.
6. **Idempotency keys** are generated once per form instance (`crypto.randomUUID()` when the form opens) so a double click or a retry replays instead of duplicating (R15). Client ids (`accountId`, `rateId`) likewise.
7. **No operation preview endpoint.** A form shows validation errors and server rejections (stale rate, locked period, insufficient lots) verbatim in plain language; a preview of the generated postings is later work.
8. **Date input** is a local date plus time in the ledger timezone, converted to an ISO instant by a tested helper (`toInstant(localDate, time, tz)`).

## Review Focus

- A stale or missing rate must show an actionable message (add the rate) rather than a generic error.
- Double submit of any form must not create two operations (the key is reused).
- Amounts like `0.000000000000000001`, `1e5`, `-5`, `١٢٣` and more decimals than the currency scale must be rejected before sending.
- A VIEWER must not be able to trigger any write, even through keyboard shortcuts.
- Switching ledger must not show the previous ledger's data from cache.
- Reports with `complete: false` must show the unvalued lines prominently, never only a total.
- An archived ledger must be read-only everywhere.
- Keyboard-only use of the operation form and the dialogs.

## File structure

- `components/ui/` (HeroUI wrappers), `components/` (shared: `AppShell`, `LedgerSwitcher`, `MoneyField`, `DateTimeField`, `AmountText`, `DataTable`, `EmptyState`, `ErrorState`, `ConfirmDialog`, `PageHeader`, ...), `components/icons/` (svg + barrel).
- `lib/trpc/` (client, provider), `lib/format/` (`formatDecimal`, `formatDate`, `toInstant`), `lib/forms/` (`useForm`, idempotency helpers), `lib/ledger/` (current-ledger hook, role helpers).
- `app/(app)/...` route tree per decision 2; page-local components under each route's `components/`.
- Test config: `vitest.ui.config.mts` (jsdom, `*.ui.test.tsx`), script `test:ui`, included in the Husky hook.

---

## Part A: Foundations

### Task A1: Styling, test tier and import rule

**Files:** `package.json`, `postcss.config.mjs`, `app/globals.css`, `eslint.config.mjs`, `vitest.ui.config.mts`, `vitest.setup.ts`, `.husky/pre-commit`.

- [ ] Install `@tailwindcss/postcss`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom` (dev). Configure Tailwind v4 through PostCSS and import `tailwindcss` plus `@heroui/styles` in `globals.css` (follow the `heroui-react` skill).
- [ ] Failing test first: an ESLint check (a tiny script test or `ESLint` API test in Vitest) proving that importing `@heroui/react` from `app/` or any `components/` folder other than `components/ui/` is an error. Then add `no-restricted-imports` with that override.
- [ ] A smoke render test (`Button` from the wrapper) proves the jsdom tier works. Commit `chore(ui): set up tailwind, heroui styles and the component test tier`.

### Task A2: UI wrapper components

**Files:** `components/ui/{Button,TextField,Select,Checkbox,Card,Modal,Table,Tabs,Badge,Tooltip,Toast,Spinner,Skeleton,Alert}/`.

**Interfaces:** each wrapper re-exports a minimal, project-named API (variants `primary | secondary | danger | ghost`, `size`, `isDisabled`, `isLoading` where relevant) and hides HeroUI's. `Toast` exposes `useToast(): { success(msg), error(msg) }` and a provider.

- [ ] Render tests: label association, disabled state, loading state announces busy, `Modal` focuses its first control and closes on Escape, `Table` renders headers with scope. Commit `feat(ui): wrap the HeroUI components the app uses`.

### Task A3: Icons, shell and navigation

**Files:** `components/icons/*.svg` + `index.ts` (SVGR through Turbopack `turbopack.rules` in `next.config.ts`), `components/AppShell/`, `components/LedgerSwitcher/`, `app/(app)/layout.tsx`, `app/(app)/l/[ledgerId]/layout.tsx`.

**Interfaces:** `AppShell({ children })` renders sidebar (Dashboard, Accounts, New operation, Journal, Rates, Assertions, Reports, Settings, Audit), top bar (ledger switcher, Clerk `UserButton`), responsive collapse. `useCurrentLedger(): { ledgerId; role; ledger; isArchived; canWrite }` built on `ledger.overview`.

- [ ] Tests: nav marks the current route (`aria-current`), the switcher lists ledgers from `ledger.list`, `canWrite` is false for VIEWER and for archived ledgers, switching ledger changes the URL segment and invalidates ledger-scoped queries.
- [ ] Verify `next build` compiles the SVG pipeline. Commit `feat(ui): add the app shell, icons and ledger switcher`.

### Task A4: Formatting, money and date fields

**Files:** `lib/format/*`, `components/MoneyField/`, `components/AmountText/`, `components/DateTimeField/`, `lib/forms/useForm.ts`, `lib/forms/idempotency.ts`.

**Interfaces:** `formatDecimal(value: string, opts: { scale: number; group?: boolean; signDisplay?: "auto" | "always" }): string` (string arithmetic only, half-even is not needed: it formats, the server rounds); `parseAmountInput(text: string, scale: number): { ok: true; value: string } | { ok: false; reason: "EMPTY" | "NOT_A_NUMBER" | "NEGATIVE" | "TOO_MANY_DECIMALS" | "EXPONENT" }`; `toInstant(localDate: string, time: string, tz: string): string`; `useForm<T>({ schema, initial, onSubmit })` returning `{ values, errors, setField, submit, isSubmitting, formError }`; `useIdempotencyKey(): string` stable per mount, with `reset()` after success.

- [ ] Failing tests first for every rule in the Review Focus about amounts; `AmountText` shows the sign as `+`/`-` text plus a colour; `toInstant` across a DST change; `useForm` does not resubmit while submitting and keeps the key on a failed submit but resets it after success.
- [ ] Commit `feat(ui): add decimal-safe formatting, money and date fields`.

---

## Part B: Ledgers and records

### Task B1: Onboarding and ledger creation

**Files:** `app/(app)/page.tsx`, `app/(app)/ledgers/new/`, `components/LedgerForm/`.

- [ ] Tests: no ledgers redirects to `/ledgers/new`; one or more redirects to the last used (stored in a cookie-free way: first by name); the form validates name, functional currency (from `ledger.systemCurrencies`) and timezone (`Intl.supportedValuesOf("timeZone")`), uses a client-generated `ledgerId`, shows a note that the functional currency is immutable (R8), and navigates to the new dashboard on success.
- [ ] Commit `feat(ui): create and select ledgers`.

### Task B2: Accounts

**Files:** `app/(app)/l/[ledgerId]/accounts/` with `components/{AccountTree,AccountForm,AccountRow}/`.

- [ ] Tests: accounts grouped by kind with children indented under their parent; system accounts are labelled and cannot be closed; creating an account sends a client `accountId`; closing a non-empty account shows the server's message; closed accounts are hidden behind a toggle and can be reopened; asset and liability forms require a currency, income and expense forms do not.
- [ ] Commit `feat(ui): manage the chart of accounts`.

### Task B3: Recording operations

**Files:** `app/(app)/l/[ledgerId]/operations/new/` with `components/{OperationTypePicker,IncomeForm,ExpenseForm,TransferForm,ConversionForm,OpeningBalanceForm,AdjustmentForm,RateOverrideField,DuplicateWarning}/`.

**Interfaces:** each form builds the exact `PostCommand` the API expects (spec section 8 layouts), shares `useIdempotencyKey`, and renders `warnings` from `operation.post` (possible duplicate, R11) after success with a link to the journal.

- [ ] Tests per form: required fields, currency matches the chosen account, conversion requires both amounts, adjustment requires a reason (R23), opening balance in a foreign currency asks for its functional cost (R21), a `RATE_STALE`/`RATE_NOT_FOUND` rejection offers "add a rate" (links to rates with the pair prefilled) or a rate override with a mandatory reason, double submit sends one request.
- [ ] Commit `feat(ui): record income, expense, transfer, conversion, opening and adjustment`.

### Task B4: Journal, reversal and correction

**Files:** `app/(app)/l/[ledgerId]/journal/` with `components/{JournalTable,JournalEntry,ReverseDialog,CorrectDialog,FilterBar}/`.

- [ ] Tests: newest first with cursor pagination ("Load more"); a reversed operation shows a "Reversed" badge and its mirror is listed as its own row linked to it; future-dated rows are marked "Future"; the reverse dialog requires a reason and defaults the date to today, offering an explicit earlier date only when allowed; the correct dialog reuses the operation form prefilled from the stored payload, with `redateIfLocked`; both dialogs are disabled for VIEWER and archived ledgers; the lot-in-use and locked-period rejections show plain explanations.
- [ ] Commit `feat(ui): browse the journal and reverse or correct operations`.

### Task B5: Rates and balance assertions

**Files:** `app/(app)/l/[ledgerId]/rates/`, `app/(app)/l/[ledgerId]/assertions/` with their components.

- [ ] Tests: the rates table lists source, type, effective instant and a "superseded" badge; adding a rate sends a client `rateId`; a correction requires choosing the rate it supersedes; an assertion form validates the amount against the account currency scale and shows the result of the last integrity check for that account.
- [ ] Commit `feat(ui): manage exchange rates and balance assertions`.

---

## Part C: Reports and administration

### Task C1: Dashboard

**Files:** `app/(app)/l/[ledgerId]/page.tsx`, `components/{NetWorthCard,BalancesTable,IncompleteBanner}/`.

- [ ] Tests: net worth total with its basis line (rate source, "closing rate", as-of date); `IncompleteBanner` lists unvalued lines with the reason and an "Add rate" link whenever `complete` is false; balances grouped by kind in native currency with the functional equivalent; an empty ledger shows a first-steps checklist (create accounts, add a rate, record an opening balance).
- [ ] Commit `feat(ui): add the dashboard`.

### Task C2: Report pages

**Files:** `app/(app)/l/[ledgerId]/reports/{net-worth,income-expense,cash-flow,statement,bridge}/` and shared `components/{ReportToolbar,ReportBasis,MonthTable}/`.

- [ ] Tests: `ReportToolbar` offers a date range, a display currency and an "as recorded on" picker (R18) and writes them to the URL query so reports are shareable; each report shows its basis; income vs expense shows realized FX as its own line below the categories; the statement shows running balances and both rows of a reversed pair; the bridge shows each line, the translation difference when the display currency differs, and a visible "reconciles" status (a non-reconciling bridge renders an error state, never a plausible number).
- [ ] Commit `feat(ui): add the reports`.

### Task C3: Settings, period lock and integrity

**Files:** `app/(app)/l/[ledgerId]/settings/`, `app/(app)/l/[ledgerId]/audit/` with components.

- [ ] Tests: display currency select persists through `settings.setDisplayCurrency` and is allowed for VIEWER; locking a period offers only ended days and explains it cannot move back without an audited reopen; reopening requires a reason (OWNER only); archiving needs a typed confirmation of the ledger name and shows the result as read-only; the audit page runs the integrity check on demand and lists findings with their code, entry and account, or a clear "no findings" state with the audit head hash and entry count.
- [ ] Commit `feat(ui): add settings, period lock, archive and the integrity check`.

---

## Final review and finish

- [ ] Accessibility and states pass over every page (loading, empty, error, archived, VIEWER) with tests added for any gap found.
- [ ] Update `README.md` with the manual run steps and environment variables.
- [ ] Whole-branch review on the most capable model, one fix pass, then finish.

## Carried forward (not in this plan)

Excel screens (6), charts, operation preview, member invitation and role management, mobile-specific layouts beyond responsive collapse, i18n, dark theme polish.
