# Wallet Home and Quick Entry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "Panel" with a wallet-style home (money available, spending, movements, a fixed quick-entry panel, rearrangeable sections), give a new user a ready wallet, and replace the sidebar with a top bar.

**Architecture:** The accounting engine (`server/domain`) is untouched. New application use cases under `server/application` build the starter wallet, the home's read model and the wallet writes on top of the existing `postInTx`, `reverseInTx` and correction core; a `wallet` tRPC router serves them. The home is a set of client sections on a three-column board whose arrangement lives in `localStorage`.

**Tech Stack:** Next 16.5.3 (`cacheComponents`), React 19.3.1, tRPC 11 + React Query 5, HeroUI v3 through `components/ui/`, Tailwind v4, Zod 4, Vitest 4, and new: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`.

**Spec:** `docs/superpowers/specs/2026-12-23-wallet-home-design.md`

## Global Constraints

From the spec, binding on every task:

- "The accounting engine and its rules do not change. New behavior lives in application use cases, the API and the UI."
- "Business logic stays on the server, so the later mobile app reuses it."
- "UI copy is Spanish; code, comments and tests are English. Decimal comma for amounts."
- "Strict TDD. React components follow the project's file split (types, consts, styles, utils, `components/` folders)."
- "Next 16 differs from older versions: read `node_modules/next/dist/docs/` before writing Next code."
- Anti-goals: no asking for a market exchange rate; no accounting words (debit, credit, entry, ledger) on the home; no spreadsheet-like table on the home.

Project rules:

- Money is text end to end. No JS `number` for an amount. Decimal arithmetic uses `d` and `roundHalfEven` from `server/domain`. A `number` is allowed only for drawing geometry (donut, sparkline) and percentages.
- `components/ui/` is the only place that imports `@heroui/*`. Icons are `.svg` files in `components/icons/` (24×24 `viewBox`, `currentColor`, exported from `index.ts`).
- No database change and no migration. Never read any `.env*` file.
- Every page starts with `await auth.protect();`, exports a unique `metadata.title` and keeps `export const instant = false;` (see `app/(app)/pages-protection.test.ts` and `app/titles.test.ts`).
- Conventional commits. No `Co-Authored-By` or any AI attribution. Never `--no-verify`.
- **Commands run through PowerShell.** Vitest fails from Git Bash (lowercase drive letter), and the Husky pre-commit hook runs `npm test`, so commits go through PowerShell too:

```bash
powershell.exe -NoProfile -Command "Set-Location -LiteralPath 'C:\Users\Nico\Desktop\ohmygold'; npm.cmd run test:unit -- <file-name-part>"
powershell.exe -NoProfile -Command "Set-Location -LiteralPath 'C:\Users\Nico\Desktop\ohmygold'; npm.cmd run test:ui -- <file-name-part>"
powershell.exe -NoProfile -Command "Set-Location -LiteralPath 'C:\Users\Nico\Desktop\ohmygold'; npm.cmd run test:db -- <file-name-part>"
```

Below, `unit X`, `ui X` and `db X` mean those three commands with `X` as the filter.

## Where the code contradicts the spec

1. **"Editar keeps the original date" is not always possible for dollars.** Lot chronology (`assertLotChronology`) refuses a replacement dated before later dollar activity on the same account, even if only the note changed. Draws of a reversed entry count at the reversal's date, so reversing "today" (the correction default) would also block a *second* edit of the same dollar expense. **Plan:** the wallet dates a reversal at the original's own date whenever the engine allows it (no later lot activity, period not locked) and at "now" otherwise. When it is not allowed, saving an edit with the original date is refused as a whole and the panel shows the engine's explanation; the user can pick a later date.
2. **"Anular warns ... and suggests Editar" rests on the same premise.** With rule 1, a dollar movement with nothing after it *can* be re-entered with its date; one with later movements cannot, and Editar cannot keep the date either. **Plan:** the warning appears only when the date would really be lost, and says to annul the later movements first instead of suggesting Editar.
3. **Reports.** The existing correction dates the reversal today, which would show the old amount twice in last month's Informes. Rule 1 also avoids this for every peso movement.

## Review Focus

1. A dollar movement with later dollar activity: edit and annul either succeed fully or change nothing, with a readable message (Task 4, Task 7).
2. A retry or double click of a movement dated "now" must send the same instant and key, or the retry becomes an `IDEMPOTENCY_CONFLICT`; a dollar retry must not recompute a different rate (Task 4, Task 6).
3. A stored arrangement that is corrupt, old, has unknown or repeated ids, or storage that throws: every section still appears exactly once (Task 9).
4. Two tabs, or React running the effect twice, on first visit: one wallet (Task 2).
5. Stale screens: Next keeps visited pages alive with their state, so figures written elsewhere must be invalidated and an untouched date must mean "now at the time of saving" (Task 5, Task 6).

## File structure

```
server/application/wallet/
  consts.ts              starter content, fixed date, fixed reasons and descriptions
  accounts.ts            which accounts count as the user's money and categories
  reversal-date.ts       rule 1 above, shared by edit, annul and the movements list
server/application/use-cases/
  create-starter-wallet.ts
  get-wallet-overview.ts
  get-wallet-movements.ts
  record-wallet-movement.ts     new and edited movements, server-supplied dollar rate
  remove-wallet-movement.ts
  create-ledger.ts       (extract seedLedgerInTx)
  correct-operation.ts   (extract correctInTx)
server/application/testing/wallet-world.ts
server/api/routers/wallet.ts
app/(app)/l/[ledgerId]/components/
  HomeScreen/  SectionBoard/  AvailableSection/  SpendingSection/  FlowsSection/
  MovementsSection/  QuickEntry/  OpeningBalanceDialog/  RemoveDialog/
app/(app)/l/[ledgerId]/{preferences,reports}/page.tsx
components/{AppShell/components/TopBar, LinkHub}
lib/testing/wallet.ts
```

---

### Task 1: Branch and commit the pending work

`main` carries a finished, verified fix (plain negative numbers in the workbook are no longer escaped) plus the new spec and this plan.

**Files:** none edited.

- [ ] **Step 1:** `git status --short` must show exactly the six fix files, the spec and this plan. Stop and ask if anything else is there.
- [ ] **Step 2:** `git switch -c feat/wallet-home` (the uncommitted changes move with it).
- [ ] **Step 3:** Commit the fix on its own (through PowerShell, so the hook passes):

```bash
git add docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md server/application/workbook/instructions.ts server/application/workbook/schema.ts server/application/workbook/schema.test.ts server/db/README.md server/infrastructure/excel/writer.test.ts
git commit -m "fix(excel): leave plain negative numbers unescaped"
```

- [ ] **Step 4:** `git add docs/superpowers/specs/2026-12-23-wallet-home-design.md docs/superpowers/plans/2026-12-23-wallet-home.md` then `git commit -m "docs: add the wallet home spec and plan"`.

---

### Task 2: A new user gets a ready wallet

**Files:**
- Create: `server/application/wallet/consts.ts`, `server/application/use-cases/create-starter-wallet.ts` (+ `.test.ts`), `server/api/routers/wallet.ts`
- Modify: `server/application/use-cases/create-ledger.ts`, `server/api/root.ts`, `server/api/routers/routers.db.test.ts`, `app/(app)/components/HomeRedirect/{HomeRedirect.tsx,hooks.ts,utils.ts,HomeRedirect.ui.test.tsx}`

**Interfaces:**
- Produces:
  - `seedLedgerInTx(tx: LedgerTx, deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; name: string; functionalCurrency: string }): Promise<void>` (the body `createLedger` runs after its replay check)
  - `WALLET_OPENED_AT = "2000-01-01"`, `STARTER_WALLET = { name: "Mi billetera", functionalCurrency: "ARS", accounts: [...] }`
  - `createStarterWallet(deps: UseCaseDeps, input: { actor: Actor }): Promise<{ ledgerId: string; created: boolean }>`
  - tRPC `wallet.createStarter` (mutation, no input)

Accounts of `STARTER_WALLET`, in this order: `Banco` (ASSET, BANK, ARS), `Efectivo` (ASSET, CASH, ARS), `Dólares` (ASSET, BANK, USD); EXPENSE `Comida, Transporte, Servicios, Salud, Hogar, Ocio, Otros`; INCOME `Sueldo, Otros ingresos`. Categories use subtype `CUSTOM`.

- [ ] **Step 1: Failing test** `create-starter-wallet.test.ts`:

```ts
const { deps, unitOfWork } = testWorld();
const first = await createStarterWallet(deps, { actor: OWNER });
expect(first.created).toBe(true);
expect(await deps.uow.listLedgers(OWNER)).toMatchObject([{ id: first.ledgerId, name: "Mi billetera", functionalCurrency: "ARS" }]);
const own = await unitOfWork.run({ ledgerId: first.ledgerId, actor: OWNER, mode: "read" }, async (tx) => (await tx.accounts.info()).filter((a) => !a.isSystem));
expect(own.map((a) => [a.name, a.kind, a.currency, a.openedAt]).sort()).toEqual(/* the 12 accounts above, all "2000-01-01" */);

// two tabs
const world = testWorld();
const [a, b] = await Promise.all([createStarterWallet(world.deps, { actor: OWNER }), createStarterWallet(world.deps, { actor: OWNER })]);
expect(a.ledgerId).toBe(b.ledgerId);
expect([a.created, b.created].sort()).toEqual([false, true]);
expect(await world.deps.uow.listLedgers(OWNER)).toHaveLength(1);

// someone who already has a ledger gets nothing new
const other = testWorld();
const { ledgerId } = await other.seed();
expect(await createStarterWallet(other.deps, { actor: OWNER })).toEqual({ ledgerId, created: false });
expect(await other.deps.uow.listLedgers(OWNER)).toHaveLength(1);
```

- [ ] **Step 2:** `unit create-starter-wallet` — fails: module not found.
- [ ] **Step 3: Implement.** Return early when `listLedgers(actor)` is not empty. Otherwise the ledger id is **derived from the user id** (SHA-256 of `"ohmygold:starter-wallet:" + userId` with `node:crypto`, formatted as a version 8, variant `8` UUID so `z.uuid()` accepts it). Run in `mode: "create"`, whose advisory lock on that id serializes the two tabs; inside, if the ledger exists (and the actor is a member, else `NotAMemberError`) return `created: false`; else `seedLedgerInTx`, then each account with `tx.accounts.create` and its own `ACCOUNT_CREATED` audit row, as `createAccount` writes it.
- [ ] **Step 4:** `unit create-` — the new tests and the untouched `create-ledger` tests pass.
- [ ] **Step 5: Router.** Add `walletRouter` with `createStarter`, register it as `wallet` in `root.ts`. In `routers.db.test.ts` add the namespace to the router test and a case: two concurrent `wallet.createStarter` calls by one new user give one ledger. `db routers` passes.
- [ ] **Step 6: Failing UI test.** In `HomeRedirect.ui.test.tsx` replace "sends someone without ledgers to create one" with: `ledger.list` returns `[]`, `wallet.createStarter` returns `{ ledgerId: LEDGER_A, created: true }` → `replace` called once with `/l/${LEDGER_A}`. Add: when `createStarter` throws, an alert "No se pudo preparar su billetera" with a "Reintentar" button and a link "Crear un libro" to `/ledgers/new`; `replace` not called.
- [ ] **Step 7:** `ui HomeRedirect` fails, implement (`entryPath` returns `undefined` for no ledgers; the hook fires the mutation once, then invalidates `ledger.list` and replaces), passes.
- [ ] **Step 8:** Commit `feat(wallet): give a new user a ready wallet`.

---

### Task 3: The home's read model

**Files:**
- Create: `server/application/wallet/{accounts,reversal-date}.ts`, `server/application/use-cases/{get-wallet-overview,get-wallet-movements}.ts` (+ tests), `server/application/testing/wallet-world.ts`
- Modify: `server/api/routers/wallet.ts`

**Interfaces:**
- Consumes: `createStarterWallet`, `readReport`, `entriesAsOf`, `postOperation`.
- Produces:

```ts
// accounts.ts
isCategory(account: AccountInfo): boolean   // INCOME/EXPENSE, not system except FEES_AND_TAXES, TAXES, INTEREST_INCOME
isMoney(account: AccountInfo): boolean      // ASSET and not system
// reversal-date.ts: the original's date when a reversal may carry it, otherwise undefined ("now")
reversalDateFor(tx: LedgerTx, ledger: LedgerRecord, entry: PostedEntry): Promise<Date | undefined>

interface Figure { currency: string; amount: string }
interface WalletOverview {
  currency: string;                       // functional
  month: string;                          // YYYY-MM of the caller's wall clock
  available: Figure[];                    // functional first (always), then others by code
  accounts: { accountId: string; name: string; subtype: string; currency: string; balance: string; hasMovements: boolean }[];
  flows: { currency: string; spent: string; earned: string; trend: { month: string; spent: string; earned: string }[] }[]; // 6 months, functional first
  spending: { currency: string; total: string; categories: { accountId: string; name: string; amount: string; percent: number }[] }[]; // this month, largest first
}
type WalletDraft =
  | { kind: "EXPENSE" | "INCOME"; accountId: string; categoryId: string; amount: string; note: string }
  | { kind: "MOVE"; accountId: string; toAccountId: string; amount: string; received: string; note: string };
interface WalletMovement {
  operationId: string; type: OperationType; description: string; effectiveAt: string;
  editedAt?: string;                       // recordedAt, only when it supersedes another
  direction: "OUT" | "IN" | "MOVE";
  accountName: string; toAccountName?: string; categoryName?: string;
  amount: string; currency: string;        // signed for OUT ("-250") and IN; unsigned for MOVE
  received?: Figure;                       // a move between currencies
  keepsDate: boolean;                      // whether annulling still lets it be re-entered with its date
  draft?: WalletDraft;                     // only what the quick-entry panel can hold
}
getWalletOverview(deps, { ledgerId, actor }): Promise<WalletOverview>
getWalletMovements(deps, { ledgerId, actor, limit? /* 1..200, default 30 */ }): Promise<{ items: WalletMovement[]; hasMore: boolean }>
// tRPC: wallet.overview({ ledgerId }), wallet.movements({ ledgerId, limit? })
```

Rules:
- "Live" operations are those that are not reversals and have no reversal. Flows, spending, `hasMovements` and movements use live ones only. Balances use every entry dated up to now.
- Spent = EXPENSE postings on `isCategory` accounts; earned = minus the INCOME postings on `isCategory` accounts; both in the posting's own `currency` and `amount`.
- `accounts`: `isMoney` accounts that are open or have a non-zero balance.
- Movements sort by `effectiveAt` desc, then `originalRecordedAt ?? recordedAt` desc, so an edit keeps its place.
- `draft` exists for single-category INCOME/EXPENSE without deductions and for TRANSFER/CONVERSION without fee. `note` is `""` when the description equals the automatic one.
- `reversalDateFor`: undefined when the entry's date is on or before `lockedThrough`, or when `tx.lots.lastActivity(accountId, currency)` is later than the entry for any posting in a non-functional currency. `keepsDate` is `reversalDateFor(...) !== undefined`; the movements use case therefore runs its own `uow.run` in read mode with `REPEATABLE_READ_READ_ONLY`.

- [ ] **Step 1: Test helper.** `wallet-world.ts`: `testWorld()` (clock 2026-03-10T15:00Z) plus `createStarterWallet`, returning `{ world, ledgerId, id(name): string, post(command), run(mode, fn) }`.
- [ ] **Step 2: Failing tests** (post with `postOperation`; dollar commands pass `rateOverrides`):

```ts
// Banco opening 1000 ARS (2000-01-01); Dólares opening 100 USD, cost 100000 ARS; expense 250 ARS Comida (03-05);
// expense 10 USD Ocio (03-06, override 1000); expense 40 ARS Comida (02-20); income 500 ARS Sueldo (03-07)
expect(o.available).toEqual([{ currency: "ARS", amount: "1210" }, { currency: "USD", amount: "90" }]);
expect(o.flows[0]).toMatchObject({ currency: "ARS", spent: "250", earned: "500" });
expect(o.flows[0]!.trend.at(-2)).toEqual({ month: "2026-02", spent: "40", earned: "0" });
expect(o.flows[1]).toMatchObject({ currency: "USD", spent: "10", earned: "0" });
expect(o.spending[0]!.categories).toEqual([{ accountId: id("Comida"), name: "Comida", amount: "250", percent: 100 }]);
expect(o.accounts.find((a) => a.name === "Efectivo")).toMatchObject({ balance: "0", hasMovements: false });

// an adjustment DECREASE of 5 ARS adds nothing to spent; a transfer Banco->Efectivo with a 3 ARS fee adds "Comisiones" 3
// reversing the 250 expense removes it and its reversal from spending and from movements
// an expense dated 2026-03-11 (after "now") is not in spent or balances

// movements
expect(items.map((m) => m.description)).toEqual(["B (03-08)", "A' (03-05, correction of A)", "Saldo inicial"]);
expect(items[1]).toMatchObject({ editedAt: expect.any(String), direction: "OUT", amount: "-300", categoryName: "Comida", accountName: "Banco" });
expect(items[0]!.editedAt).toBeUndefined();
// draft of an expense whose description is its category name has note ""
// a dollar expense with a later dollar expense on the same account has keepsDate false, the later one true
```

- [ ] **Step 3:** `unit get-wallet` fails; implement; passes.
- [ ] **Step 4:** Add the two queries to `walletRouter`; one `db routers` case calls both on a starter wallet.
- [ ] **Step 5:** Commit `feat(wallet): add the home's read model`.

---

### Task 4: Wallet writes, with the server supplying the dollar rate

**Files:**
- Create: `server/application/use-cases/{record-wallet-movement,remove-wallet-movement}.ts` (+ tests)
- Modify: `server/application/use-cases/correct-operation.ts`, `server/application/wallet/consts.ts`, `server/api/routers/wallet.ts`

**Interfaces:**
- Consumes: `postInTx`, `reverseInTx`, `findReplay`, `peekFifoCost`, `reversalDateFor`, `parsePostCommand`, `requireUuidAccountIds`.
- Produces:

```ts
// consts.ts
WALLET_REASONS = { expenseCost: "Costo de los dólares gastados", lastExchange: "Cotización del último cambio", lotCost: "Costo de los últimos dólares",
                   stated: "Valor del cambio indicado", edit: "Editado desde el inicio", annul: "Anulado desde el inicio" }
MOVE_DESCRIPTION = "Movimiento entre cuentas"; OPENING_DESCRIPTION = "Saldo inicial"

walletMovementSchema // strict discriminated union on kind; common: idempotencyKey, replaces?: uuid
//  EXPENSE { accountId, categoryId, amount, at, note }
//  INCOME  { accountId, categoryId, amount, at, note, rate? }
//  MOVE    { accountId, toAccountId, amount, received?, at, note }
//  OPENING { accountId, amount, rate? }          (no `replaces`)
type WalletMovementInput = z.input<typeof walletMovementSchema>
recordWalletMovement(deps, { ledgerId, actor, movement: unknown }): Promise<{ operationId: string; replayed: boolean; warnings: DuplicateWarning[] }>
removeWalletMovement(deps, { ledgerId, actor, operationId, idempotencyKey }): Promise<{ reversalOperationId: string; replayed: boolean }>
// correct-operation.ts: the body of correctOperation, usable inside a caller's write unit of work.
correctInTx(tx, deps, { ledger, actor, operationId, reason, reverseAt?, idempotencyKey,
  build: (prior: OperationRecord | null) => Promise<PostCommand>,   // called after the reversal, or with the prior record on a replay
}): Promise<CorrectOperationResult>
// tRPC: wallet.record({ ledgerId, movement: walletMovementSchema }), wallet.remove({ ledgerId, operationId, idempotencyKey })
```

Behaviour of `recordWalletMovement`, one `write` unit of work:
- Description: trimmed `note`, else the category's name, else `MOVE_DESCRIPTION`; `OPENING` uses `OPENING_DESCRIPTION`.
- `MOVE`: same currency → TRANSFER (`received` ignored); one side functional → CONVERSION, `received` required; two different foreign currencies → `ValidationError` ("use Nueva operación").
- `OPENING`: dated `<account.openedAt>T00:00:00.000Z` (2000-01-01 for starter accounts). A foreign account needs `rate` (else `ValidationError`); cost `EXPLICIT` = `roundHalfEven(amount × rate, functional.scale)`.
- Rate override, only when the account's currency is not the functional one:
  - EXPENSE: `peekFifoCost(lots, accountId, currency, amount, functional, at) / amount`, to 18 places. Lots are read **after** the reversal when editing.
  - INCOME, first that exists: `movement.rate`; the replaced operation's rate for the same currency; the rate of the live CONVERSION with the latest `effectiveAt` (its posting in that currency with `rate.source === "EXECUTED"`); `unitCostFunctional` of the newest non-voided lot of that currency with quantity left; else throw `RateNotFoundError`.
- **Replay:** look the key up first. If a prior operation exists, reuse its payload's `rateOverrides` instead of deriving them, then let `findReplay` compare.
- With `replaces`: `correctInTx` with `WALLET_REASONS.edit` and `reverseAt = reversalDateFor(tx, ledger, originalEntry)`.

`removeWalletMovement`: a prior reversal of `operationId` under the key → replayed (another operation under the key → `IdempotencyConflictError`); else `reverseInTx` with `WALLET_REASONS.annul` and `requestedEffectiveAt = reversalDateFor(...)`, plus the `OPERATION_REVERSED` audit row as `reverseOperation` writes it.

- [ ] **Step 1: Failing tests.** Extend `wallet-world.ts` with `record(movement)`, `remove(operationId, key)`, `overview()`, `movements()` and `seqCount()`.

```ts
// expense in dollars: opening 100 USD at "1000", expense 10 USD → no user input about rates
const lunch = await record({ kind: "EXPENSE", accountId: usd, categoryId: id("Comida"), amount: "10", at: "2026-03-05T12:00:00.000Z", note: "", idempotencyKey: "k1" });
const entry = await entryOf(lunch.operationId);
expect(entry.postings).toHaveLength(2);                       // no exchange gain or loss
expect(entry.postings.map((p) => p.functionalAmount.toFixed()).sort()).toEqual(["-10000", "10000"]);
// lots bought at two prices, expense spanning both: still 2 postings plus the lot draw, no FX posting

// income rate precedence
//   after MOVE Banco→Dólares amount "120000" received "100" (and an older lot at 1000): income posts rate "1200"
//   only the opening lot at 1000: rate "1000"
//   nothing: rejects RateNotFoundError; the same movement with rate "1100" posts "1100"
//   editing that income keeps "1100" without sending it again

// replay (pesos and dollars, new and edited): second identical call → { replayed: true }, seqCount unchanged
// the same key with another amount → IdempotencyConflictError

// descriptions
expect(movement.description).toBe("Comida");                  // empty note
expect(move.description).toBe("Movimiento entre cuentas");

// refusals leave the books untouched
await expect(record(expense("101"))).rejects.toBeInstanceOf(InsufficientLotsError);
await expect(record(expense("1", { at: "2026-03-01T00:00:00.000Z" }))) /* after a 03-05 expense */.rejects.toBeInstanceOf(OutOfOrderLotActivityError);

// editing
//   pesos: the replacement keeps the date, the reversal is dated the original's date, spending shows the new figure once
//   latest dollar expense: edit, then edit again, both with the original date → succeed
//   dollar expense with a later dollar expense: edit with its date → OutOfOrderLotActivityError, seqCount unchanged;
//   the same edit dated after the later one → succeeds
// removing
//   latest dollar expense: reversal dated its date, and the same expense can be recorded again with that date
//   one with later dollar activity: reversal dated "now"; replaying the same key → replayed true
//   an income whose dollars were spent → LotInUseError
// OPENING of Dólares "100" at rate "1000": effectiveAt 2000-01-01, functional 100000; without rate → ValidationError
// a VIEWER → ForbiddenError
```

- [ ] **Step 2:** `unit wallet-movement` fails.
- [ ] **Step 3:** Extract `correctInTx` first and run `unit correct-operation` (all existing tests stay green, unchanged). Then implement the two use cases; `unit wallet-movement` passes.
- [ ] **Step 4:** Add `record` and `remove` to `walletRouter`; one `db routers` case records a dollar expense twice with one key and removes it.
- [ ] **Step 5:** Commit `feat(wallet): record, edit and remove movements without asking for a rate`.

---

### Task 5: The new home, reading only

**Files:**
- Create: `app/(app)/l/[ledgerId]/components/{HomeScreen,AvailableSection,SpendingSection,FlowsSection,MovementsSection}/`, `components/icons/{food,transport,utilities,health,house,leisure,salary,income,other}.svg`, `lib/testing/wallet.ts`
- Modify: `app/(app)/l/[ledgerId]/page.tsx` (title `Inicio`), `components/icons/index.ts`, `lib/ledger/refresh.ts`, `app/(app)/l/[ledgerId]/states.ui.test.tsx`
- Delete: `components/DashboardScreen/`, and `BalancesTable/`, `NetWorthCard/` if `grep` shows no other importer

**Interfaces:**
- Consumes: `wallet.overview`, `wallet.movements` (Task 3); `FirstSteps`, `QueryState`, `formatDecimal`, `formatInstant`, `formatTimestamp`.
- Produces: `overview(over?)` and `movement(over?)` builders in `lib/testing/wallet.ts`; `<AvailableSection/>`, `<SpendingSection/>`, `<FlowsSection/>`, `<MovementsSection/>` (each a `<section aria-labelledby>` with an `h2`, reading its own query); `useRefreshBooks` also invalidates `utils.wallet`.

Layout: three columns `lg:grid-cols-[22rem_minmax(0,1fr)_22rem]`, stacked below `lg`; column 1 Available, Spending, Flows; column 2 Movements; column 3 the panel (Task 6). Headings: "Disponible", "Gasto por categoría", "Este mes", "Movimientos". The page has an `h1` "Inicio". "Este mes" shows, per currency, a "Gastos" and an "Ingresos" tile, each with a small trend line over the six months of `flows[].trend`. The donut is an inline SVG chart (not an icon) with `aria-hidden` plus a text list with percentage chips; donut and trend geometry are pure functions in `utils.ts`, tested first (`[]`, all zeros and a single value draw without `NaN`). Dollars are written `US$ 90,00`; other currencies as the app already writes them (`1.210,00 ARS`). Category icons are matched by starter category name, anything else gets `other`. A wallet with no money accounts (a "Nuevo libro") shows `FirstSteps` instead of the board.

- [ ] **Step 1: Failing tests** `HomeScreen.ui.test.tsx` with `renderInLedger`:

```ts
expect(region("Disponible")).toHaveTextContent("1.210,00 ARS");
expect(region("Disponible")).toHaveTextContent("US$ 90,00");       // separate line, never summed
expect(screen.queryByText("Incompleto")).not.toBeInTheDocument();
expect(within(region("Gasto por categoría")).getByRole("listitem", { name: /Comida/ })).toHaveTextContent("100%");
expect(within(region("Este mes")).getByText(/Gastos/).closest("div")).toHaveTextContent("250,00 ARS");
const rows = within(region("Movimientos")).getAllByRole("listitem");
expect(rows[0]).toHaveTextContent("−250,00 ARS");                  // U+2212
expect(rows[1]).toHaveTextContent("+500,00 ARS");
expect(rows[2]).not.toHaveTextContent(/[+−]/);                     // between own accounts
expect(rows[0]).toHaveTextContent("Editado 23 dic 2026");          // only the edited one
expect(screen.queryByRole("table")).not.toBeInTheDocument();
expect(document.body).not.toHaveTextContent(/débito|crédito|asiento|libro mayor/i);
// plus: loading status, error with "Reintentar", empty movements text, FirstSteps when accounts is []
```

- [ ] **Step 2:** `ui HomeScreen` fails; implement; passes.
- [ ] **Step 3:** In `states.ui.test.tsx` swap the "Panel" page for "Inicio" (`HomeScreen`) and add `wallet.overview` / `wallet.movements` to `DATA`. Add a test for `useRefreshBooks` that a refresh refetches `wallet.overview`.
- [ ] **Step 4:** `ui states`, `ui icons`, `unit titles` pass. Commit `feat(home): replace the panel with the wallet home`.

---

### Task 6: The quick-entry panel

**Files:**
- Create: `app/(app)/l/[ledgerId]/components/QuickEntry/` (`QuickEntry.tsx`, `QuickEntryProvider.tsx`, `hooks.ts`, `utils.ts` + `utils.test.ts`, `types.ts`, `consts.ts`, `styles.ts`, `index.ts`, `components/{CategoryPicker,Keypad}/`, `QuickEntry.ui.test.tsx`)
- Modify: `lib/forms/useForm.ts`, `HomeScreen`

**Interfaces:**
- Consumes: `wallet.record`, `account.list`, `Form`, `Tabs`, `Select`, `MoneyField`, `DateTimeField`, `TextField`, `useRefreshBooks`, `categoriesOf`, `holdingAccounts`.
- Produces:
  - `useForm` also returns `replaceValues(next: Values): void` (sets all values, clears errors).
  - `pressKey(text: string, key: "0".."9" | "," | "back"): string`
  - `receivedFor(input: { amount: string; rate: string; fromIsFunctional: boolean; scale: number }): string` — `amount / rate` from the functional currency, `amount × rate` into it, half-even; `""` when either does not parse.
  - `QuickEntryProvider` and `useQuickEntry(): { form, tab, setTab, editing?: WalletMovement, startEdit(movement: WalletMovement): void, cancelEdit(): void }`

The provider holds the whole draft **above** the sections, so it survives a section being moved (Task 9). `values.at` is `null` until the user picks a date; the field shows now. On submit with `null`, the instant is `wallClock()` taken once **per idempotency key** and reused by every retry.

Tabs `Gasto` (`Pagado con`, categories, amount), `Ingreso` (`Recibido en`, categories, amount), `Mover` (`Desde`, `Hacia`, amount); all with `Cuándo` and `Nota (opcional)`, submit button `Guardar`. `Mover` between currencies adds `Valor del cambio` and `Recibe`, computed until typed by hand; changing the amount or the rate goes back to computed. `Hacia` offers accounts of the same currency, plus the functional one, plus any currency when `Desde` is functional. `Ingreso` shows `Valor del cambio` only after `RATE_NOT_FOUND` for a foreign account. Categories are native radios drawn as round icons. A read-only ledger disables the form through `Form`'s `readOnlyReason`.

- [ ] **Step 1: Failing unit tests:**

```ts
expect(pressKey("12", ",")).toBe("12,");
expect(pressKey("12,", ",")).toBe("12,");
expect(pressKey("", ",")).toBe("0,");
expect(pressKey("12,5", "back")).toBe("12,");
expect(receivedFor({ amount: "120000", rate: "1200", fromIsFunctional: true, scale: 2 })).toBe("100");
expect(receivedFor({ amount: "10", rate: "1.150,5", fromIsFunctional: false, scale: 2 })).toBe("11505");
expect(receivedFor({ amount: "1000", rate: "3", fromIsFunctional: true, scale: 2 })).toBe("333.33");
expect(receivedFor({ amount: "10", rate: "0", fromIsFunctional: true, scale: 2 })).toBe("");
```

- [ ] **Step 2:** `unit QuickEntry` fails; implement `utils.ts`; passes.
- [ ] **Step 3: Failing UI tests** (inside `HomeScreen`, fake `Date`):

```ts
// Gasto: choose "Pagado con" Efectivo, radio "Comida", type "1.250,50", press "Guardar"
expect(inputsOf("wallet.record")[0]).toMatchObject({ movement: { kind: "EXPENSE", accountId: CASH.id, categoryId: COMIDA.id, amount: "1250.5", note: "", at: "<fake now as written on the wall>" } });
// then the amount is empty again, and wallet.overview and wallet.movements were refetched
// keypad: buttons "1","2",",","5" give "12,5"; "Borrar" gives "12,"
// Mover Banco → Dólares: amount "120000", "Valor del cambio" "1200" shows "100" in "Recibe"; typing "99" sends received "99"
// Ingreso into Dólares: first answer apiError appCode RATE_NOT_FOUND → the field appears → the resubmit carries rate
// retry: first answer is a network error, fake clock +60s, "Guardar" again → identical `at` and `idempotencyKey`
// double click on "Guardar" → one call
// LOTS_INSUFFICIENT shows "La cuenta no tiene tanto en esa fecha" and keeps what was typed
// no submit without an account, a category and a positive amount
```

- [ ] **Step 4:** `ui QuickEntry` fails; implement; `ui QuickEntry`, `ui states` (the viewer and archived cases write nothing) and `ui forms` pass.
- [ ] **Step 5:** Commit `feat(home): add the quick-entry panel`.

---

### Task 7: Saldo inicial, Editar, Anular

**Files:**
- Create: `app/(app)/l/[ledgerId]/components/{OpeningBalanceDialog,RemoveDialog}/`
- Modify: `AvailableSection`, `MovementsSection`, `QuickEntry`, `HomeScreen.ui.test.tsx`

**Interfaces:**
- Consumes: `useQuickEntry().startEdit`, `wallet.record` (`OPENING`, `replaces`), `wallet.remove`, `Modal`, `useForm`.
- Produces: account cards with `Saldo inicial` when `!hasMovements && canWrite`; movement rows with `Editar` (only with a `draft`) and `Anular`, both named after the movement (`aria-label="Editar Comida"`).

Editing fills the panel from `draft` and `effectiveAt` (the date is sent unchanged unless the user changes it), titles it `Editar movimiento`, shows `Cancelar`, and sends `replaces`. Entering or leaving edit mode calls `renewKey()`. If the edited movement disappears (annulled), the panel leaves edit mode. The remove dialog is titled `Anular <description>`, confirms with `Anular movimiento`, and when `keepsDate` is false adds: "Hay movimientos posteriores en dólares: si lo anula, no podrá volver a cargarlo con esta fecha. Para corregirlo sin perderla, anule primero esos movimientos." If `keepsDate` is false because of a locked period and every figure is in the functional currency, say "Esa fecha está en un período bloqueado: la anulación quedará con la fecha de hoy."

- [ ] **Step 1: Failing tests:**

```ts
// "Saldo inicial" appears on the Dólares card (hasMovements false), not on Banco (true)
// its dialog asks "Importe (USD)" and "Valor del cambio"; submit sends { kind: "OPENING", accountId: USD.id, amount: "100", rate: "1000", idempotencyKey }
// a peso account asks no "Valor del cambio"
// "Editar Supermercado": the panel is titled "Editar movimiento", tab Gasto, amount "250", note "Supermercado"
//   changing the amount to "300" sends { replaces: <operationId>, amount: "300", at: <the movement's effectiveAt> }
//   "Cancelar" empties the panel and the next save has no `replaces`
// a movement without draft has no "Editar"
// "Anular Comida" → confirm → wallet.remove { operationId, idempotencyKey }; the warning shows only when keepsDate is false
// a viewer sees none of the three actions
```

- [ ] **Step 2:** `ui HomeScreen` fails; implement; passes, and `ui states` still passes.
- [ ] **Step 3:** Commit `feat(home): set opening balances and edit or remove movements`.

---

### Task 8: Top bar, Ajustes, Reportes and Movimientos

**Files:**
- Create: `app/(app)/l/[ledgerId]/preferences/page.tsx` (title `Ajustes`), `app/(app)/l/[ledgerId]/reports/page.tsx` (title `Reportes`), `components/LinkHub/`
- Modify: `components/AppShell/{AppShell.tsx,consts.ts,types.ts,styles.ts,AppShell.ui.test.tsx}`, `components/AppShell/components/TopBar/`, journal `page.tsx` + `JournalScreen.tsx` (title `Movimientos`, action link `Nueva operación` to `/operations/new`), the tests that look for `Diario`
- Delete: `components/AppShell/components/{Sidebar,NavLink}/`, `components/AppShell/hooks.ts`, `components/icons/menu.svg` (and its export)

**Interfaces:**
- Produces: `NAV_ITEMS: { label: "Inicio" | "Movimientos" | "Reportes" | "Ajustes"; section: string; icon: Icon; covers: string[] }[]`; `<LinkHub title links={[{ label, href }]} />`.

Active item: Inicio on the ledger root only; Movimientos covers `/journal`, `/operations`; Reportes `/reports`; Ajustes `/preferences`, `/accounts`, `/rates`, `/assertions`, `/audit`, `/import-export`, `/settings`. Icon buttons have accessible names and `title`; the active one is dark. Brand and `LedgerSwitcher` stay left, `UserButton` right. Ajustes links: "Cuentas y categorías", "Tipos de cambio", "Saldos declarados", "Importar y exportar", "Configuración", "Auditoría". Reportes links: the five reports with their current names. The linked screens keep their look.

Before writing: read `node_modules/next/dist/docs/app/api-reference/functions/use-pathname.md`, section "Cache Components" — on a dynamic route `usePathname` needs a `Suspense` boundary above it, and the build fails without one.

- [ ] **Step 1: Failing tests** in `AppShell.ui.test.tsx`: the navigation "Libro" has exactly the four links with those `href`s; at `/l/A/rates` only Ajustes has `aria-current="page"`; at `/l/A/operations/new` only Movimientos; outside a ledger there is no navigation; the skip link still works; there is no "Navegación" toggle button. Add both hubs to `states.ui.test.tsx` and a case that the journal links to "Nueva operación".
- [ ] **Step 2:** `ui AppShell` fails; implement; `ui AppShell`, `ui states`, `ui Journal`, `ui icons`, `unit titles`, `unit pages-protection` pass.
- [ ] **Step 3:** `npm.cmd run build` succeeds. Commit `feat(shell): replace the sidebar with a top bar`.

---

### Task 9: Visual direction and rearranging the home

**Files:**
- Create: `app/(app)/l/[ledgerId]/components/SectionBoard/` (`SectionBoard.tsx`, `hooks.ts`, `utils.ts` + `utils.test.ts`, `consts.ts`, `types.ts`, `styles.ts`, `index.ts`, `components/{Column,MovableSection}/`, `SectionBoard.ui.test.tsx`), `components/icons/grip.svg`
- Modify: `package.json`, `package-lock.json`, `HomeScreen`, the five sections (header takes the handle), `app/globals.css`

**Interfaces:**
- Produces:

```ts
type SectionId = "available" | "spending" | "flows" | "movements" | "quickEntry";
type Layout = [SectionId[], SectionId[], SectionId[]];
DEFAULT_LAYOUT: Layout = [["available", "spending", "flows"], ["movements"], ["quickEntry"]];
parseLayout(stored: string | null): Layout
moveSection(layout: Layout, active: SectionId, over: SectionId | "column-0" | "column-1" | "column-2"): Layout
storageKey(userId: string): string            // `ohmygold.home-layout.v1:${userId}`
useHomeLayout(userId: string | null | undefined): { layout: Layout; move(active, over): void; reset(): void; isDefault: boolean }
```

- [ ] **Step 1:** Install (the only new dependency; `npm view` on 2026-12-23: core 6.3.1, sortable 10.0.0, utilities 3.2.2, all `react >=16.8`, so React 19.3 is in range): `npm.cmd install @dnd-kit/core@^6.3.1 @dnd-kit/sortable@^10.0.0 @dnd-kit/utilities@^3.2.2`. The newer `@dnd-kit/react` is still 0.x.
- [ ] **Step 2: Failing unit tests:**

```ts
expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
for (const bad of ["", "{", "null", "[]", '{"a":1}', '[["nope"]]']) expect(parseLayout(bad)).toEqual(DEFAULT_LAYOUT);
expect(parseLayout('[["movements","movements","nope"],[],["quickEntry"]]').flat().sort()).toEqual(DEFAULT_LAYOUT.flat().sort());
expect(moveSection(DEFAULT_LAYOUT, "flows", "available")).toEqual([["flows", "available", "spending"], ["movements"], ["quickEntry"]]);
expect(moveSection(DEFAULT_LAYOUT, "quickEntry", "movements")).toEqual([["available", "spending", "flows"], ["quickEntry", "movements"], []]);
expect(moveSection([["available"], [], ["quickEntry"]] as Layout, "available", "column-1")).toEqual([[], ["available"], ["quickEntry"]]);
expect(moveSection(DEFAULT_LAYOUT, "flows", "flows")).toEqual(DEFAULT_LAYOUT);
```

- [ ] **Step 3:** `unit SectionBoard` fails; implement `utils.ts`; passes.
- [ ] **Step 4: Failing UI tests** (mock `useAuth` from `@clerk/nextjs`; add the same mock to `states.ui.test.tsx`):

```ts
// every section has a button "Mover sección <heading>"; "Restablecer" is disabled on the default layout
// a layout stored for user_1 is shown in that order; user_2 sees the default
// "Restablecer" restores the default and it stays after a remount
// localStorage.getItem and setItem throwing: the home renders and can still be rearranged
// userId not yet known: default, nothing written
// keyboard: with getBoundingClientRect stubbed by column and position, focus "Mover sección Este mes",
//   {Space} {ArrowRight} {Space} → the section is in the second column (await with waitFor)
// an amount typed in the panel is still there after the panel is moved to another column
```

- [ ] **Step 5: Implement.** One `DndContext` (`closestCorners`; `PointerSensor` with `activationConstraint: { distance: 8 }`; `KeyboardSensor` with `sortableKeyboardCoordinates`), one `SortableContext` per column, each column also `useDroppable` with a minimum height so an empty one accepts. Listeners go on the handle only (`setActivatorNodeRef`), so the sections' own controls and text selection keep working. `screenReaderInstructions` and `announcements` are written in Spanish in `consts.ts`. Read the stored layout with `useSyncExternalStore` (server snapshot = default). `ui SectionBoard`, `ui HomeScreen`, `ui states` pass.
- [ ] **Step 6: Visual direction (5.6),** scoped to the home and the top bar, since the other screens keep their look. In `globals.css`, inside `@layer base`, a `.wallet-theme` class overrides HeroUI's theme variables (soft light background, white surface, near-black accent for dark buttons, large radius), and `body:has(.wallet-theme)` takes the same background. Confirm the variable names with the HeroUI `get_theme_variables` tool before writing them. Cards `rounded-3xl bg-surface`, buttons pill-shaped, colour only on category icons, chart segments and income.
- [ ] **Step 7: Verify everything.** `npm.cmd test`; `npx.cmd tsc --noEmit`; `npx.cmd eslint .`; `npm.cmd run test:db`; `npm.cmd run build`.
- [ ] **Step 8: In the browser** (`npm.cmd run dev`, signed in; stop only the server you started): a user with no ledger lands on "Mi billetera"; opening balances; a peso and a dollar expense; buy dollars; edit and annul; drag a section with the mouse and with the keyboard into an empty column, reload, "Restablecer"; narrow the window to one column and rearrange again. Report anything that could not be checked.
- [ ] **Step 9:** Commit `feat(home): arrange the sections by drag and drop`.
