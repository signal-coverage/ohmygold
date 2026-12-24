# Categories as Labels on Movements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One editable category list per movement type; every expense, income, transfer and conversion carries exactly one category, changeable without annulling it; fees no longer exist.

**Architecture:** Categories live in their own table and a movement's category in a mutable `movement_category` label row, so operations and postings stay append-only and the category never enters the command payload. Expenses and incomes balance against two system accounts per ledger ("Gastos", "Ingresos"); reports group what reaches them by the label.

**Tech Stack:** Next 16.5 (cacheComponents), React 19, tRPC 11, HeroUI v3 (through `components/ui`), Prisma 8 RC on Postgres, exceljs, Vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-24-categories-design.md`

## Phase map

One phase per app page, in order. **A phase ends with a user check: the next one does not start until the user has tried the page and said it is ready.**

| Phase | Page | Tasks |
| --- | --- | --- |
| 1 | Inicio (`/l/[ledgerId]`) | 1-7 |
| 2 | Movimientos, with Corregir and Nueva operación | 8-11 |
| 3 | Ajustes: Categorías and Cuentas | 12-15 |
| 4 | Reportes | 16 |
| 5 | Importar y exportar, then the rules that need every writer | 17-19 |

## Global Constraints

- One category list per type: expense, income, transfer, conversion. Create, rename, delete.
- Every expense, income, transfer and conversion has exactly one category of its type. Opening balances and adjustments have none.
- A new book (and a new user's wallet) starts with no categories and no movements.
- A name is unique within its list, ignoring case and extra spaces. A category has a name, an icon and a colour from those the app already has.
- A category used by at least one live movement cannot be deleted: the message says how many and links to them. Annulled and replaced versions keep showing the name.
- A category-only change does not annul or re-create the movement, shows no "Editado" badge and goes to the audit log. It is refused in a locked period. Renaming is always allowed.
- A movement's title is its note, else its category's current name. Spending and income reports group by category. Transfers and conversions are neither.
- No fee in any form: forms, correction dialog, API, Excel. No splits, no income deductions.
- Excel lists the categories with their type and each movement names its category. Old files need not import.
- Operations and postings stay append-only.
- UI copy in Spanish ("usted" form), HeroUI only through `components/ui`. Code, comments and tests in English.
- Strict TDD: the failing test is written and seen failing before the code.
- Read the matching guide under `node_modules/next/dist/docs/` before writing a page or using a Next API.
- Never read `.env*`. Never reset or drop a database. Never run a migration against the development database without asking. Leave a running dev server alone.
- Conventional commits, no attribution lines, never `--no-verify`. The pre-commit hook runs `npm test`.
- Run `npm` scripts from PowerShell.
- One page at a time: stop at the end of each phase.

**Per-task check, before every commit:** `npm test` passes and `npx tsc --noEmit` reports nothing new. Record the `tsc` output once before Task 1 as the baseline. Update every test the change breaks; never delete an assertion to make it pass unless the behaviour it checked is gone.

## Review Focus

1. A stale screen sends a category that was deleted, belongs to another list or does not exist: nothing is written and the message says why. (Task 3)
2. Name variants (`"  comida "`, doubled inner spaces, all blanks) must not create twins or empty names. (Task 2)
3. The "in N movements" count ignores annulled and replaced versions, or a category can never be deleted. (Tasks 2, 12)
4. A retry of the same save after the category was renamed replays; the same key with another category conflicts. (Task 3)
5. A move whose accounts change from one currency to two must not send the category chosen from the other list. (Task 6)

## Database

`npm run test:db` uses a throwaway database. Check that `TEST_DATABASE_URL` is unset first (`Test-Path Env:TEST_DATABASE_URL` answers `False`).

The only change to the development database is the additive migration of Task 1, applied at the end of Phase 1 after asking.

---

## Phase 1: Inicio

Ends with the home working on a new book: create categories, record, edit, change a category.

Half-working on later pages until their phase:

- Movimientos: a movement saved without a note has an empty title and shows no category; "Corregir" cannot open one recorded from the home (annulling works).
- Nueva operación: still posts to category accounts; a new book offers only "Comisiones", "Impuestos" and "Intereses ganados", and those movements cannot be edited from the home.
- Ajustes: categories cannot be renamed or deleted yet; Cuentas still creates income and expense accounts that the home no longer offers.
- Reportes: what the home records shows as "Gastos" and "Ingresos"; statement lines without a note are blank.
- Excel: export and import keep the movements but lose their categories.
- **Books created before this phase lack the two new accounts, so saving on them fails.** Nothing has to be deleted: use a new book.

### Task 1 (Inicio): Store categories and labels

**Files:**
- Create: `server/application/categories/consts.ts`, `server/infrastructure/prisma/store/categories.ts`, a migration under `server/db/migrations/app/`
- Modify: `server/db/contract.prisma` (and emitted `contract.json`, `contract.d.ts`), `server/application/ports.ts`, `server/application/testing/{memory-store.ts, store-contract.ts}`, `server/infrastructure/prisma/store/index.ts`, `server/db/{migrations.db.test.ts, roles-rls.db.test.ts, README.md}`

**Interfaces:**
- Produces, `categories/consts.ts` (no imports, client code uses it):

```ts
export const CATEGORY_TYPES = ["EXPENSE", "INCOME", "TRANSFER", "CONVERSION"] as const;
export const CATEGORY_ICONS = ["food", "transport", "utilities", "health", "house", "leisure", "salary", "income", "transfer", "other"] as const;
export const CATEGORY_COLOURS = ["orange", "sky", "amber", "rose", "violet", "pink", "emerald", "teal", "neutral"] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];
export type CategoryIconKey = (typeof CATEGORY_ICONS)[number];
export type CategoryColourKey = (typeof CATEGORY_COLOURS)[number];
export const CATEGORY_NAME_MAX = 40;
export const CATEGORY_ICON_LABELS: Record<CategoryIconKey, string>; // Comida, Transporte, Servicios, Salud, Hogar, Ocio, Sueldo, Ingreso, Transferencia, Otros
export const CATEGORY_COLOUR_LABELS: Record<CategoryColourKey, string>; // Naranja, Celeste, Ámbar, Rosa, Violeta, Fucsia, Esmeralda, Turquesa, Gris
export const isCategoryType: (type: string) => type is CategoryType;
export const normalizeCategoryName = (name: string) => name.trim().replace(/\s+/g, " ");
export const categoryNameKey = (name: string) => normalizeCategoryName(name).toLocaleLowerCase("es");
```

- Produces, `ports.ts`:

```ts
export interface CategoryRecord { id: string; type: CategoryType; name: string; icon: CategoryIconKey; colour: CategoryColourKey; status: "ACTIVE" | "DELETED" }
// LedgerTx
categories: {
  all(): Promise<CategoryRecord[]>;
  get(id: string): Promise<CategoryRecord | null>;
  create(category: Omit<CategoryRecord, "status">): Promise<void>;
  update(id: string, patch: Partial<Pick<CategoryRecord, "name" | "icon" | "colour" | "status">>): Promise<void>;
  /** operationId -> categoryId. */
  labels(): Promise<ReadonlyMap<string, string>>;
  labelOf(operationId: string): Promise<string | null>;
  /** Sets or replaces the category of an operation. */
  label(operationId: string, categoryId: string): Promise<void>;
};
```

- [ ] **Step 1: Write the failing store contract tests**

```ts
// store-contract.ts, inside parts.includes("core")
describe("categories", () => {
  const food = { id: randomUUID(), type: "EXPENSE" as const, name: "Comida", icon: "food" as const, colour: "orange" as const };
  it("stores a category, changes it and keeps it once deleted", async () => {
    await write((tx) => tx.categories.create(food));
    expect(await read((tx) => tx.categories.all())).toEqual([{ ...food, status: "ACTIVE" }]);
    await write((tx) => tx.categories.update(food.id, { name: "Super", status: "DELETED" }));
    expect(await read((tx) => tx.categories.get(food.id))).toEqual({ ...food, name: "Super", status: "DELETED" });
    expect(await read((tx) => tx.categories.get(randomUUID()))).toBeNull();
  });
});

// inside parts.includes("journal")
it("labels an operation and replaces the label", async () => {
  const [a, b] = [randomUUID(), randomUUID()];
  const operation = newOperation();
  await write(async (tx) => {
    for (const [id, name] of [[a, "A"], [b, "B"]] as const) await tx.categories.create({ id, type: "EXPENSE", name, icon: "other", colour: "neutral" });
    await tx.operations.insert(operation);
    await tx.categories.label(operation.id, a);
  });
  expect(await read((tx) => tx.categories.labelOf(operation.id))).toBe(a);
  await write((tx) => tx.categories.label(operation.id, b));
  expect(await read((tx) => tx.categories.labels())).toEqual(new Map([[operation.id, b]]));
});
```

- [ ] **Step 2: Run** `npx vitest run server/application/testing`. Expected: FAIL, `tx.categories` is undefined.
- [ ] **Step 3: Add the port and the memory store** (two new arrays in `LedgerData`, changed only through `edit`). Run again. Expected: PASS.
- [ ] **Step 4: Add the schema** to `contract.prisma`, following `BalanceAssertion` and its `policy_all`:

```prisma
enum CategoryType {
  @@type("pg/text@1")
  EXPENSE    = "EXPENSE"
  INCOME     = "INCOME"
  TRANSFER   = "TRANSFER"
  CONVERSION = "CONVERSION"
}

enum CategoryStatus {
  @@type("pg/text@1")
  ACTIVE  = "ACTIVE"
  DELETED = "DELETED"
}

model Category {
  id        Uuid           @id @onCreate(uuid(7))
  ledgerId  Uuid
  type      CategoryType
  name      String
  icon      String
  colour    String
  status    CategoryStatus @default(ACTIVE)
  createdAt DateTime       @default(now())
  createdBy String

  ledger    Ledger             @relation(fields: [ledgerId], references: [id], onDelete: Restrict)
  movements MovementCategory[]

  @@unique([ledgerId, id])
  @@rls
  @@map("category")
}

model MovementCategory {
  operationId Uuid     @id
  ledgerId    Uuid
  categoryId  Uuid
  createdAt   DateTime @default(now())
  createdBy   String

  ledger    Ledger    @relation(fields: [ledgerId], references: [id], onDelete: Restrict)
  operation Operation @relation(fields: [ledgerId, operationId], references: [ledgerId, id], onDelete: Restrict)
  category  Category  @relation(fields: [ledgerId, categoryId], references: [ledgerId, id], onDelete: Restrict)

  @@index([ledgerId, categoryId])
  @@rls
  @@map("movement_category")
}
```

plus the back-relation lists on `Ledger` and `Operation`, and `category_isolation` / `movement_category_isolation` policies with the same `"ledgerId"` `using` and `withCheck` as `account_isolation`. Name uniqueness is enforced by the use cases under the ledger write lock, not by an index.

- [ ] **Step 5: Plan the migration** (offline, writes files only): `npm run db:emit`, `npx prisma migration plan --name categories`, `npx prisma migration ref set db <new migration dir>`. Append to its `migration.ts` a `rawSql` operation shaped like `hardeningStep` in `20261222T1005_access_control/migration.ts`, with:

```sql
GRANT SELECT, INSERT ON category, movement_category TO ohmygold_app
GRANT UPDATE (name, icon, colour, status) ON category TO ohmygold_app
GRANT UPDATE ("categoryId") ON movement_category TO ohmygold_app
```

then `node server/db/migrations/app/<dir>/migration.ts`. Do not apply it to the development database here.

- [ ] **Step 6: Implement** `createCategories(tx, env): LedgerTx["categories"]` in the Prisma store, following `accounts.ts`, and register it in `createLedgerTx`.
- [ ] **Step 7: Update the database tests**: `category` and `movement_category` in `EXPECTED_TABLES` (alphabetical), both in `SCOPED` with `"ledgerId"`, and one row of each in `seedTenant`. Add the migration's row to the README hardening matrix.
- [ ] **Step 8: Run** the per-task check and `npm run test:db` (throwaway database). Expected: PASS.
- [ ] **Step 9: Commit** `git add server; git commit -m "feat(db): store categories and movement labels"`

---

### Task 2 (Inicio): List and create categories

**Files:**
- Create: `server/application/use-cases/{list-categories.ts, create-category.ts, categories.test.ts}`, `server/api/routers/category.ts`
- Modify: `server/api/root.ts`, `lib/ledger/refresh.ts` (`useRefreshBooks` also invalidates `utils.category`)

**Interfaces:**
- Consumes: `tx.categories`, `categories/consts`, `liveEntries`, `requireActiveLedger`.
- Produces (every input also takes `{ ledgerId: string; actor: Actor }`):

```ts
export interface CategoryListItem { id: string; type: CategoryType; name: string; icon: CategoryIconKey; colour: CategoryColourKey; movements: number }
listCategories(deps, input): Promise<CategoryListItem[]>            // ACTIVE only, by name
createCategory(deps, input & { type, name, icon, colour }): Promise<{ id: string }>
```

  Router `category.{list, create}`. Writes audit `CATEGORY_CREATED` (`entityType: "category"`).

- [ ] **Step 1: Write the failing tests** (`categories.test.ts`, on `setupPostingWorld`)

```ts
const base = () => ({ ledgerId: w.ledgerId, actor: OWNER });
const create = (name: string, type: CategoryType = "EXPENSE") => createCategory(w.world.deps, { ...base(), type, name, icon: "food", colour: "orange" });
const list = () => listCategories(w.world.deps, base());

it("starts with none", async () => expect(await list()).toEqual([]));
it("tidies the name and refuses a twin in the same list only", async () => {
  await create("  Comida   rápida ");
  expect((await list())[0]).toMatchObject({ name: "Comida rápida", movements: 0 });
  await expect(create("comida RÁPIDA")).rejects.toThrow("ya existe una categoría con ese nombre");
  await expect(create("Comida rápida", "INCOME")).resolves.toBeDefined();
  await expect(create("   ")).rejects.toThrow(ValidationError);
  await expect(create("x".repeat(41))).rejects.toThrow(ValidationError);
});
it("counts only live movements", async () => {
  const { id } = await create("Comida");
  const posted = await w.post(w.commands.expenseArs("10"));
  await w.run("write", (tx) => tx.categories.label(posted.operationId, id));
  expect((await list())[0]!.movements).toBe(1);
  await reverseOperation(w.world.deps, { ...base(), operationId: posted.operationId, idempotencyKey: "undo", reason: "undo" });
  expect((await list())[0]!.movements).toBe(0);
});
```

- [ ] **Step 2: Run** `npx vitest run server/application/use-cases/categories.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** the two use cases (zod input through `parseInput`; `icon` and `colour` are `z.enum` over the consts), the router and the refresh.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server lib; git commit -m "feat(categories): list and create per movement type"`

---

### Task 3 (Inicio): Label movements on the write path

The category is optional here; Task 18 makes it required.

**Files:**
- Create: `server/application/use-cases/{assign-category.ts, movement-category.test.ts}`
- Modify: `server/application/use-cases/{post-in-tx.ts, post-operation.ts, correct-operation.ts, reverse-in-tx.ts}`, `server/api/routers/{operation.ts, category.ts}`

**Interfaces:**
- Produces:

```ts
postInTx(tx, deps, { ...as today, categoryId?: string })
findReplay(tx, key: string, payload: unknown, categoryId?: string): Promise<OperationRecord | null>
postAuditedInTx(tx, deps, { ledger, actor, command, categoryId? })
postOperation(deps, { ledgerId, actor, command, categoryId? })
CorrectOperationInput.categoryId?: string
CorrectInTxInput.categoryId?: string
assignCategory(deps, { ledgerId, actor, operationId: string, categoryId: string }): Promise<void>
```

  Routers: `operation.post` and `operation.correct` take `categoryId?: uuid`; `category.assign({ ledgerId, operationId, categoryId })`.

- Rules: a given category must exist, be ACTIVE and have `type === command.type`; with OPENING_BALANCE or ADJUSTMENT it is refused (`ValidationError`, path `categoryId`), before anything is written. The label is stored with the operation. `reverseInTx` copies the original's label to the reversal, so reports resolve any entry by its own operation. On a replay, a given category that differs from the stored label is an `IdempotencyConflictError`. Duplicate warnings keep only matches with the same label. `assignCategory` accepts only live POSTING operations, calls `assertPostable` with the operation's `effectiveAt` (locked period, archived book), does nothing when the label is already that one, else relabels and audits `CATEGORY_CHANGED` with `before`/`after` `{ categoryId }`.

- [ ] **Step 1: Write the failing tests** (`movement-category.test.ts`)
  - "labels the operation it posts": `labelOf(operationId)` equals the id.
  - "refuses a category of another type, a deleted one and an unknown one, writing nothing": each rejects with `ValidationError`; `w.stats()` equals its value before.
  - "refuses a category on an opening balance or an adjustment".
  - "keeps the label on the reversal, and gives the replacement its own": after `correctOperation` with another category, original and reversal carry the first, the replacement the second.
  - "replays the same request after the category was renamed, and refuses the same key with another category".
  - "does not warn of a duplicate under another category": two identical commands (different keys, same description) under two categories give `warnings: []`; under one, one warning.
  - "changes the category without a new operation, and audits it": `lastSeq` and the operation count unchanged, one `CATEGORY_CHANGED` row.
  - "does nothing for the category it already has": audit count unchanged.
  - "refuses a locked period, an annulled or replaced movement, and another type's category": locked through `tx.ledgers.update({ lockedThrough: "2026-03-31" })` rejects with `PeriodLockedError`; the others with `ValidationError` ("el movimiento ya no está vigente", "debe ser una categoría de gastos").
- [ ] **Step 2: Run** that file. Expected: FAIL.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server; git commit -m "feat(categories): label movements and change the label"`

---

### Task 4 (Inicio): The home reads show the category

Unlabelled movements keep grouping and naming by account, so current behaviour holds.

**Files:**
- Modify: `server/application/use-cases/{reports-shared.ts, get-wallet-overview.ts, get-wallet-movements.ts}`, `server/application/{system-keys.ts, wallet/accounts.ts, workbook/schema.ts}`
- Modify: `app/(app)/l/[ledgerId]/components/{SpendingSection, MovementsSection/components/MovementRow}`, `components/CategoryIcon/{consts.ts, types.ts, utils.ts, CategoryIcon.tsx, CategoryIcon.ui.test.tsx}`, `lib/testing/wallet.ts`

**Interfaces:**
- Produces:

```ts
ReportContext.categories: ReadonlyMap<string, CategoryRecord>   // deleted ones included
ReportContext.labels: ReadonlyMap<string, string>               // operationId -> categoryId
categoryOf(ctx, operationId: string): CategoryRecord | undefined
CategorySpending = { categoryId: string; name: string; icon?: CategoryIconKey; colour?: CategoryColourKey; amount: string; percent: number } // accountId when unlabelled
WalletMovement += categoryIcon?: CategoryIconKey; categoryColour?: CategoryColourKey   // categoryName = the label's name
CategoryIconProps = { name?: string; icon?: CategoryIconKey; colour?: CategoryColourKey; isMove?: boolean }
// icon + colour win; else isMove -> MOVE_LOOK; else the look by name, as today.
```

- Rules: add `SYSTEM_KEYS.expenses = "EXPENSES"` and `SYSTEM_KEYS.income = "INCOME"` (workbook labels "Gastos", "Ingresos"; not seeded until Task 6) and count both in `isCategory`. A posting to a user's income or expense account, or to one of those two, groups under its operation's label; rounding, exchange and adjustment accounts stay by account. Title = `description || category name`: `WalletMovement.description` gets it on the server. Key the maps from `CATEGORY_ICONS`/`CATEGORY_COLOURS` to the icons and whole Tailwind class names already in `CategoryIcon/consts.ts`.

- [ ] **Step 1: Write the failing tests**
  - overview: "groups spending by category, not by account": two expenses on account "Comida" labelled "Super" and "Delivery" give two rows with those names.
  - movements: "takes name, look and title from the label, renamed or deleted included" (posted with `description: ""`).
  - `CategoryIcon.ui.test.tsx`: "takes its look from the icon and colour given, whatever its name".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** `readReport` loads `categories.all()` and `categories.labels()`; `getWalletMovements` reads the same two. Home components pass `icon` and `colour` to `CategoryIcon` and key by `categoryId`.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server app components lib; git commit -m "feat(categories): group and title home movements by category"`

---

### Task 5 (Inicio): The category form

**Files:**
- Create: `components/CategoryForm/` (component, hooks, consts, styles, types, index, `CategoryForm.ui.test.tsx`)
- Modify: `lib/testing/wallet.ts`

**Interfaces:**
- Consumes: `category.create`; `RadioGroup`, `TextField`, `Button`, `Form`, `useForm`.
- Produces:

```ts
CategoryFormProps = { type: CategoryType; onSaved: (categoryId: string) => void; onCancel: () => void }
// lib/testing/wallet.ts
export const CATEGORIES: RouterOutputs["category"]["list"]; // Comida (COMIDA_ID, EXPENSE, 3 movements), Sueldo (SUELDO_ID, INCOME, 0)
```

The form: "Nombre" text field; radio group "Icono" (each option is the icon with its label as screen-reader text) and "Color" (same with a swatch); defaults `other` and `neutral`; submit "Guardar".

- [ ] **Step 1: Write the failing UI tests**
  - "creates a category with the name, icon and colour chosen": type "Mascotas", radios "Salud" and "Rosa", "Guardar"; `category.create` input equals `{ ledgerId, type: "EXPENSE", name: "Mascotas", icon: "health", colour: "rose" }`, and `onSaved` gets the new id.
  - "shows the server's refusal of a repeated name" (`apiError` from `category.create`).
- [ ] **Step 2: Run** `npm run test:ui`. Expected: FAIL.
- [ ] **Step 3: Implement.** Check the HeroUI docs for `RadioGroup` through the existing wrapper in `components/ui`.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add components lib; git commit -m "feat(categories): form to create a category"`

---

### Task 6 (Inicio): Quick entry records labels; new books start empty

**Files:**
- Modify: `server/application/{system-keys.ts, commands.ts, use-cases/record-wallet-movement.ts, use-cases/get-wallet-movements.ts, use-cases/create-starter-wallet.ts, wallet/consts.ts}`, `server/application/workbook/{schema.ts, parse-rows.ts}`
- Modify: `app/(app)/l/[ledgerId]/components/QuickEntry/{consts.ts, types.ts, utils.ts, hooks.ts, components/CategoryPicker, components/EntryForm}`
- Modify: `server/application/testing/wallet-world.ts`, `lib/testing/wallet.ts`
- Test: record-wallet-movement, get-wallet-movements, get-wallet-overview, create-starter-wallet, system-keys, create-ledger, build-template tests; `QuickEntry.ui.test.tsx`, `HomeScreen.ui.test.tsx`

**Interfaces:**
- Consumes: `category.list`, `CategoryForm` (Task 5).
- Produces:

```ts
// SYSTEM_ACCOUNT_SPECS gains
{ key: SYSTEM_KEYS.expenses, name: "Gastos", kind: "EXPENSE", subtype: "SYSTEM" }
{ key: SYSTEM_KEYS.income, name: "Ingresos", kind: "INCOME", subtype: "SYSTEM" }
walletMovementSchema: EXPENSE, INCOME and MOVE take categoryId: z.uuid()
WalletDraft = every variant has categoryId: string; note is the raw description
// wallet-world
category(name: string): string   // id of a category the helper creates, by the old starter names, plus "Transferencias" and "Cambios"
```

- Behaviour: `record` checks the category against the movement's type (MOVE: TRANSFER when both accounts share a currency, else CONVERSION), passes it as `categoryId` on save, edit and replay, a draft exists only for a labelled movement, posts one line on the system account and sends `description: note`. `commands.ts` allows an empty description for INCOME, EXPENSE, TRANSFER and CONVERSION (still required for the other two), and so does the workbook's `Description` column. `MOVE_DESCRIPTION` goes away. `STARTER_WALLET` keeps only its three money accounts. `walletCommands` posts to "Gastos"/"Ingresos" and returns `categoryId`, which the `post` helper strips from the command and passes alongside.

- [ ] **Step 1: Write the failing tests**

```ts
it("records an expense on the books' expense account, under its category", async () => {
  const { record, category, id, movements } = await setupWalletWorld();
  const { operationId } = await record({ kind: "EXPENSE", accountId: id("Banco"), categoryId: category("Comida"), amount: "250", at: "2026-03-10T12:00:00.000Z", note: "" });
  expect((await movements())[0]).toMatchObject({ operationId, description: "Comida", categoryName: "Comida", draft: { categoryId: category("Comida"), note: "" } });
});
```

  - "takes a transfer category between accounts of one currency and a conversion category between two", each refusing the other with `categoryId`.
  - starter wallet: "starts with no categories and no movements".
  - UI, `QuickEntry.ui.test.tsx` (handler `category.list`):
    - "offers the categories of the chosen kind".
    - "says there are none and offers a new one": text "Todavía no hay categorías de gastos." and button "+ Nueva".
    - "creates one from the panel without saving the movement, and chooses it": no `wallet.record` call; the new radio is checked.
    - "offers the transfer or the conversion list once both accounts are chosen".
    - "drops the chosen category when a move turns from one currency into two": save is refused with "Elija una categoría." and nothing is sent.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** `CategoryPicker` receives `CategoryListItem[]` and an `onNew`. "+ Nueva" opens a `Modal` with `CategoryForm` of the current type; **render the modal outside the quick-entry `<Form>`**, since React submit events bubble through portals. `pickAccount` clears `categoryId` when the list type changes. `commandSchema` requires the category on all three tabs.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server app lib; git commit -m "feat(quick-entry)!: categories as labels, none on a new book"`

---

### Task 7 (Inicio): Change only the category from "Editar"

**Files:**
- Modify: `app/(app)/l/[ledgerId]/components/QuickEntry/{utils.ts, hooks.ts}`, `QuickEntry.ui.test.tsx`

**Interfaces:**
- Consumes: `category.assign` (Task 3), `WalletDraft` (Task 6).
- Produces: `onlyCategoryChanged(values: QuickEntryValues, draft: WalletDraft): boolean` = the category differs and every other value equals `draftValues(draft)`.

- [ ] **Step 1: Write the failing tests**
  - "saves only the category when nothing else changed": one `category.assign`, no `wallet.record`, toast "Cambios guardados".
  - "records an edit when the amount changes too", carrying the chosen category.
  - "shows the refusal of a locked period" (`apiError` from `category.assign`) as the form's error.
- [ ] **Step 2: Run** `npm run test:ui`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add app; git commit -m "feat(quick-entry): change a movement's category alone"`

### Phase 1 user check (stop here)

- [ ] **Real database, additive** (Task 1's migration: two tables and grants, no data lost). The running app does not match the development database until it is applied. Ask the user; on approval run `npm run db:migrate`.
- [ ] The user tries, on a new book ("Nuevo libro") with an account or two created in Ajustes → Cuentas: the list starts empty; "+ Nueva" creates a category; one expense, one income, one move within a currency and one between two; "Editar" changing only the category, then the amount too; "Anular".
- [ ] Do not start Phase 2 until the user says the home is ready.

---

## Phase 2: Movimientos, Corregir and Nueva operación

The correction dialog and Nueva operación share `components/OperationForm`, so they change together. Fees go away here.

Half-working on later pages until their phase: Ajustes (no rename or delete; Cuentas still creates income and expense accounts), Reportes (grouped as "Gastos" and "Ingresos"), Excel (categories are not carried).

### Task 8 (Movimientos): Remove fees

**Files:**
- Modify: `server/application/{commands.ts, plan-operation.ts, context.ts, system-keys.ts}`, `server/application/workbook/{keys.ts, schema.ts}`, `server/application/wallet/accounts.ts`, `server/application/use-cases/get-wallet-movements.ts`
- Modify: `server/domain/rules/{transfer.ts, conversion.ts, types.ts}` (and `disposal.ts` if a helper is left unused)
- Modify: `lib/accounts/options.ts`, `lib/testing/accounts.ts`, `components/OperationForm/{consts.ts, types.ts, utils.ts, components/TransferFields, components/ConversionFields, components/AmountPicker, components/AccountPicker}`
- Modify: `app/(app)/l/[ledgerId]/journal/components/CorrectDialog/utils.ts`, `app/(app)/l/[ledgerId]/reports/statement/components/StatementTable/utils.ts` (comment only)
- Delete: `components/OperationForm/components/FeeFields/`
- Test: the tests beside those files that mention fees (find with `fee|Fee|FEES` over `server`, `lib`, `components`, `app`)

**Interfaces:**
- Produces: `postCommandSchema` TRANSFER and CONVERSION without `fee`; `SystemAccounts` without `fees`; `SYSTEM_KEYS` without `fees`, `taxes` and `interestIncome`; `OperationValues` without `hasFee`, `feeAmount`, `feeCategoryId`.

- [ ] **Step 1: Write the failing tests**

```ts
// server/application/commands.test.ts
it("refuses a fee on a transfer and on a conversion", () => {
  const common = { idempotencyKey: "k", effectiveAt: "2026-03-10T12:00:00.000Z", description: "x", fromAccountId: "a", toAccountId: "b" };
  const fee = { amount: { currency: "ARS", amount: "1" }, expenseAccountId: "c" };
  expect(() => parsePostCommand({ ...common, type: "TRANSFER", amount: { currency: "ARS", amount: "10" }, fee })).toThrow(ValidationError);
  expect(() => parsePostCommand({ ...common, type: "CONVERSION", from: { currency: "ARS", amount: "10" }, to: { currency: "USD", amount: "1" }, fee })).toThrow(ValidationError);
});

// server/application/system-keys.test.ts
it("seeds no fee, tax or interest account", () => {
  const names = SYSTEM_ACCOUNT_SPECS.map((s) => s.name);
  for (const name of ["Comisiones", "Impuestos", "Intereses ganados"]) expect(names).not.toContain(name);
});
```

In `NewOperationScreen.ui.test.tsx`, add: on the transfer and conversion forms, `screen.queryByText(/comisión/i)` is null.

- [ ] **Step 2: Run** `npx vitest run server/application/commands.test.ts server/application/system-keys.test.ts` and `npm run test:ui`. Expected: the new tests FAIL.
- [ ] **Step 3: Remove** the schema field, the `fee.expenseAccountId` account ref, `feeOf`, the fee blocks of `planTransfer`/`planConversion`, the fee currency in `currencyCodesOf`, the three system accounts, their workbook labels and key mapping, the fee conditions of `draftOf`, the form fields and `fee()` in the correction dialog. `COUNTED_SYSTEM_KEYS` keeps `expenses` and `income`. Delete the tests of fee behaviour.
- [ ] **Step 4: Run** the per-task check. Expected: PASS; a search for `fee` finds only the new refusal tests.
- [ ] **Step 5: Commit** `git add -A server lib components app; git commit -m "feat!: remove fees"`

---

### Task 9 (Movimientos): The list shows the category

**Files:**
- Modify: `server/application/use-cases/get-journal.ts`, `app/(app)/l/[ledgerId]/journal/components/JournalEntry`, `lib/testing/journal.ts`

**Interfaces:**
- Consumes: `categoryOf` (Task 4).
- Produces: `JournalItem += category?: { id: string; name: string; icon: CategoryIconKey; colour: CategoryColourKey }`

- Rules: `JournalItem.description` stays the raw note; the entry shows `description || category.name`, plus the category's name under it. `CorrectDialog`'s title follows the same rule.

- [ ] **Step 1: Write the failing tests**
  - journal use case: "carries each movement's category, deleted ones included".
  - `JournalScreen.ui.test.tsx`: "shows the category, and uses it as title without note".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server app lib; git commit -m "feat(categories): show them in Movimientos"`

---

### Task 10 (Movimientos): One category in Nueva operación and Corregir

**Files:**
- Modify: `server/application/commands.ts`, `server/application/plan-operation.ts`
- Modify: `components/OperationForm/**`, `app/(app)/l/[ledgerId]/journal/components/CorrectDialog/**`, `app/(app)/l/[ledgerId]/operations/new/**`, `lib/accounts/{options.ts, options.test.ts}`
- Modify: `server/application/testing/{rich-ledger.ts, large-workbook.ts, workbook.ts}` and DB tests that use deductions or several lines

**Interfaces:**
- Consumes: `category.list`, `operation.post/correct` with `categoryId` (Task 3), `JournalItem.category` (Task 9).
- Produces:

```ts
// commands
INCOME: { assetAccountId, incomeLines: [line] }   // exactly one, no deductionLines
EXPENSE: { assetAccountId, lines: [line] }        // exactly one
OperationFormProps.onSubmit(command: PostCommandInput, extra: { categoryId?: string; onlyCategory: boolean })
OperationValues.categoryId   // a category id, for the four labelled types
```

- Behaviour: the form sends the "Gastos" or "Ingresos" system account as the line, picks the category with `Select` "Categoría" (the list of its type), and its description is "Nota (opcional)" for the four labelled types. The correction dialog starts from `item.category.id`. `isBookkeeping` treats the system keys `EXPENSES` and `INCOME` as not bookkeeping, so `originalValues` reads them as the category line; `categoriesOf` and `CATEGORY_KEYS` go. The server still accepts a missing category (Task 18).

- [ ] **Step 1: Write the failing tests**
  - commands: "takes exactly one line and no deductions".
  - OperationForm `utils.test.ts`: an expense builds `lines` on the `EXPENSES` account and requires the category ("Elija una categoría.").
  - `NewOperationScreen.ui.test.tsx`: `operation.post` carries `categoryId`; a transfer can be saved with an empty note.
  - correction dialog: "opens a movement recorded from the home with its category".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check and `npm run test:db`. Expected: PASS; a search for `deductionLines` finds nothing outside `server/domain`.
- [ ] **Step 5: Commit** `git add server components app lib; git commit -m "feat(categories)!: one category in every operation form"`

---

### Task 11 (Movimientos): Change a movement's category

**Files:**
- Modify: `app/(app)/l/[ledgerId]/journal/components/{JournalScreen, JournalEntry, CorrectDialog}`
- Create: `app/(app)/l/[ledgerId]/journal/components/CategoryDialog/`

**Interfaces:**
- Consumes: `category.assign`, `category.list`, `JournalItem.category`, `onlyCategory` (Task 10).

- [ ] **Step 1: Write the failing tests** (`JournalScreen.ui.test.tsx`)
  - "changes the category of a live movement" via a "Cambiar categoría" button opening a dialog with that type's list; absent on annulled entries, reversals, openings and adjustments.
  - "assigns instead of correcting when only the category changed in the correction dialog".
- [ ] **Step 2: Run** `npm run test:ui`. Expected: FAIL.
- [ ] **Step 3: Implement.** A locked-period refusal shows as the form's error.
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add app; git commit -m "feat(categories): change a movement's category from Movimientos"`

### Phase 2 user check (stop here)

No database step.

- [ ] The user tries: titles and categories in Movimientos; "Cambiar categoría"; "Corregir" on a movement recorded from the home, changing only the category and then the amount; Nueva operación for each type, with no fee anywhere and an empty note.
- [ ] Do not start Phase 3 until the user says Movimientos is ready.

---

## Phase 3: Ajustes

Half-working on later pages until their phase: Reportes (grouped as "Gastos" and "Ingresos"), Excel (categories are not carried).

### Task 12 (Ajustes): Rename and delete categories

**Files:**
- Create: `server/application/use-cases/{update-category.ts, delete-category.ts}`
- Modify: `server/application/use-cases/categories.test.ts`, `server/application/errors.ts`, `server/api/{errors.ts, routers/category.ts}`

**Interfaces:**
- Produces:

```ts
updateCategory(deps, input & { categoryId, name, icon, colour }): Promise<void>   // the type never changes
deleteCategory(deps, input & { categoryId }): Promise<void>         // status DELETED
export class CategoryNotFoundError extends ApplicationError   // code "CATEGORY_NOT_FOUND" -> NOT_FOUND
export class CategoryInUseError extends ApplicationError      // code "CATEGORY_IN_USE"
```

  Router `category.{update, remove}`. Writes audit `CATEGORY_UPDATED`, `CATEGORY_DELETED`.

- [ ] **Step 1: Write the failing tests**

```ts
it("renames keeping icon and colour, even onto another spelling of its own name", async () => {
  const { id } = await create("comida");
  await updateCategory(w.world.deps, { ...base(), categoryId: id, name: "Comida", icon: "food", colour: "orange" });
  expect((await list())[0]).toMatchObject({ name: "Comida", icon: "food", colour: "orange" });
});
it("refuses to delete a category with live movements", async () => {
  const { id } = await create("Comida");
  const posted = await w.post(w.commands.expenseArs("10"));
  await w.run("write", (tx) => tx.categories.label(posted.operationId, id));
  await expect(deleteCategory(w.world.deps, { ...base(), categoryId: id })).rejects.toThrow("La categoría «Comida» está en 1 movimiento. Cámbiele la categoría antes de eliminarla.");
  await reverseOperation(w.world.deps, { ...base(), operationId: posted.operationId, idempotencyKey: "undo", reason: "undo" });
  await deleteCategory(w.world.deps, { ...base(), categoryId: id });
  expect(await list()).toEqual([]);
});
it("lets the name of a deleted category be used again", async () => {
  const { id } = await create("Comida");
  await deleteCategory(w.world.deps, { ...base(), categoryId: id });
  await expect(create("Comida")).resolves.toBeDefined();
});
```

Plural message: `está en N movimientos. Cámbieles la categoría antes de eliminarla.`

- [ ] **Step 2: Run** `npx vitest run server/application/use-cases/categories.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server; git commit -m "feat(categories): rename and delete"`

---

### Task 13 (Ajustes): The Categorías screen

**Files:**
- Create: `app/(app)/l/[ledgerId]/categories/page.tsx` and `categories/components/CategoriesScreen/` (component, hooks, consts, styles, types, index, `CategoriesScreen.ui.test.tsx`)
- Modify: `components/CategoryForm/`, `app/(app)/l/[ledgerId]/preferences/components/PreferencesScreen/consts.ts`

**Interfaces:**
- Consumes: `category.list/update/remove`, `CategoryForm`; `Tabs`, `Modal`, `QueryState`.
- Produces: `CategoryFormProps.category?: { id: string; name: string; icon: CategoryIconKey; colour: CategoryColourKey }` (with it the form updates instead of creating).

The page is like `journal/page.tsx` with title "Categorías". Preferences gets `{ label: "Categorías", section: "/categories" }`. Tabs: "Gastos", "Ingresos", "Transferencias", "Conversiones". Each row: icon, name, "N movimientos", "Editar", "Eliminar". Button "Nueva categoría". Empty list: "Todavía no hay categorías de este tipo."

- [ ] **Step 1: Write the failing UI tests** (handlers `category.list: () => CATEGORIES`, rendering as the other screen tests do)
  - "shows one tab per type with that type's categories": four tabs; "Comida" under Gastos, not under Ingresos.
  - "opens the form for the tab's type": "Nueva categoría" on Ingresos creates with `type: "INCOME"`.
  - "renames keeping its icon and colour": "Editar" on Comida, change the name, save; `category.update` carries `icon: "food", colour: "orange"`.
  - "does not delete a category with movements, and says how many": "Eliminar" on Comida shows "está en 3 movimientos"; no `category.remove` call.
  - "deletes an unused one after confirming".
- [ ] **Step 2: Run** `npm run test:ui`. Expected: the new tests FAIL; `app/titles.test.ts` and `pages-protection.test.ts` stay green once the page exists.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add app components; git commit -m "feat(categories): manage them under Ajustes"`

---

### Task 14 (Ajustes): From a category in use to its movements

**Files:**
- Modify: `server/application/use-cases/get-journal.ts`, `server/api/routers/operation.ts`, `app/(app)/l/[ledgerId]/journal/{page.tsx, components/JournalScreen}`, the `CategoriesScreen`

**Interfaces:**
- Produces: `getJournal` and `operation.journal` take `categoryId?: string` (live movements under it only); journal URL `/l/{ledgerId}/journal?category={categoryId}`.

- [ ] **Step 1: Write the failing tests**
  - `get-journal`: "filters the live movements of a category" (annulled and replaced ones absent; the number of items equals the count of `listCategories`).
  - JournalScreen: "shows the movements of the category in the address, and lets the filter go".
  - CategoriesScreen: "links a category in use to its movements" (`href` as above, link text "Ver movimientos").
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read `node_modules/next/dist/docs/app/api-reference/functions/use-search-params.md`; wrap `JournalScreen` in `<Suspense>` as `rates/page.tsx` does, and mock `next/navigation` with `lib/testing/navigation.ts` in the tests that render it (`states.ui.test.tsx` too).
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server app; git commit -m "feat(categories): see the movements that use one"`

---

### Task 15 (Ajustes): Cuentas stops creating categories

**Files:**
- Modify: `server/application/use-cases/{create-account.ts, create-account.test.ts, archive-ledger.test.ts, id-validation.test.ts}`, `server/infrastructure/prisma/testing/world.ts`, `server/infrastructure/excel/round-trip.db.test.ts`
- Modify: `app/(app)/l/[ledgerId]/accounts/components/{AccountForm, AccountsScreen}`, `app/(app)/l/[ledgerId]/preferences/components/PreferencesScreen/consts.ts`

- Behaviour: `createAccount` refuses kinds INCOME and EXPENSE ("las categorías se gestionan en Categorías"). Kind options drop both; the screen's description becomes "Dónde está su dinero."; the preferences link becomes "Cuentas". Import does not go through `createAccount`; test helpers that still need an income or expense account create it through the store.

- [ ] **Step 1: Write the failing tests**
  - create-account: "refuses an income or an expense account".
  - accounts screen UI: "offers only money and debt accounts".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check and `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `git add server app; git commit -m "feat(accounts)!: categories are no longer accounts"`

### Phase 3 user check (stop here)

No database step.

- [ ] The user tries: the four tabs; create, rename, change icon and colour; delete an unused category; try a used one and follow "Ver movimientos"; Cuentas offers no income or expense kinds.
- [ ] Do not start Phase 4 until the user says Ajustes is ready.

---

## Phase 4: Reportes

Half-working until Phase 5: Excel does not carry categories.

### Task 16 (Reportes): Income, expense and statements by category

**Files:**
- Modify: `server/domain/reports/flows.ts`, `server/application/use-cases/{get-income-expense.ts, get-account-statement.ts}`
- Test: `flows.test.ts`, their use case tests, the income-expense and statement UI tests

**Interfaces:**
- Consumes: `ReportContext.categories` and `labels`, `categoryOf` (Task 4).
- Produces: `IncomeExpenseInput.labels?: ReadonlyMap<string, { id: string; name: string }>` (by operationId).

- Rules: in the income-expense report a posting to a user's income or expense account, or to "Gastos"/"Ingresos", groups under its operation's label and the row puts the category's id and name in `accountId` and `name`, so the screen does not change. The statement line's description is `description || category name`. `get-net-worth-bridge` shares `incomeExpense` and passes no labels.

- [ ] **Step 1: Write the failing tests**
  - `flows.test.ts`: "groups labelled operations by category and leaves realized FX apart"; a reversal nets out inside its category.
  - income-expense: "shows one row per category, not per account".
  - statement: "titles a movement without note by its category".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check. Expected: PASS.
- [ ] **Step 5: Commit** `git add server; git commit -m "feat(reports): group by category"`

### Phase 4 user check (stop here)

No database step.

- [ ] The user tries: the income and expense report by category, and an account statement with a movement without note.
- [ ] Do not start Phase 5 until the user says Reportes is ready.

---

## Phase 5: Importar y exportar, and closing

### Task 17 (Importar y exportar): Excel carries categories

**Files:**
- Modify: `server/application/workbook/{schema.ts, model.ts, parse-rows.ts, plan-import.ts, rows.ts, keys.ts, instructions.ts}`, `server/application/use-cases/{export-ledger.ts, replay-workbook.ts, build-template.ts}`, `server/application/testing/workbook.ts`, `README.md`
- Test: the workbook, export, import, preview, template and `server/infrastructure/excel` tests

**Interfaces:**
- Produces:

```ts
export const WORKBOOK_SCHEMA_VERSION = 3;
export interface CategoryRow { at; key: string; type: CategoryType; name: string; icon: CategoryIconKey; colour: CategoryColourKey; status: "ACTIVE" | "DELETED" } // `at` as the other rows
WorkbookData.categories: CategoryRow[]   // no longer AccountRow[]
OperationRow.category?: string           // a CategoryRow key; column "Category" / "Categoría"
```

  `Categories` sheet columns: Key (`CAT-n`), Type, Name, Icon, Colour, Status, with Spanish headers and values (`Activa`, `Eliminada`, the labels of `categories/consts`) and dropdowns. Every account, income and expense ones included, goes to `Accounts` (keys `ACC-n`, and its Kind dropdown takes all five kinds). Reversal rows carry no category.

- [ ] **Step 1: Write the failing tests**
  - export: "lists categories with their type and names each movement's" (one deleted category used by an annulled movement included, `status: "DELETED"`).
  - import: "restores categories, their status and each movement's label" (export, import into a new ledger, compare `listCategories` and the labels by name).
  - plan-import: "reports an unknown category key, a category of another type and a repeated active name", each at its sheet and row.
  - template: its `categories` are the two examples (`EJ-CAT-1` Comida, expense; `EJ-CAT-2` Sueldo, income), its example expense posts to the "Gastos" account and names `EJ-CAT-1`, and its Journal matches.
- [ ] **Step 2: Run** `npx vitest run server/application server/infrastructure`. Expected: FAIL.
- [ ] **Step 3: Implement.** Replay creates every category as ACTIVE, posts with `categoryId`, then sets the deleted ones to DELETED after the last operation (an annulled movement may use one). `ImportSummary.accounts` still counts accounts plus categories. Update instruction lines about categories and the README's Excel table.
- [ ] **Step 4: Run** the per-task check and `npm run test:db` (the round-trip test). Expected: PASS.
- [ ] **Step 5: Commit** `git add server README.md; git commit -m "feat(excel)!: categories sheet and a category per movement"`

---

### Task 18 (Cierre): A category is required everywhere

Every writer sends one by now, so the server can insist.

**Files:**
- Modify: `server/application/{wallet/accounts.ts, use-cases/post-in-tx.ts, use-cases/get-wallet-overview.ts, workbook/plan-import.ts}`
- Modify: `components/CategoryIcon/**` and its callers
- Modify: `server/application/testing/{posting-world.ts, rich-ledger.ts, large-workbook.ts, workbook.ts}` and the DB tests that post movements

- Behaviour: `postInTx` requires a category for the four labelled types. An imported labelled row without category is an issue on its row. `isCategory` = system key `EXPENSES` or `INCOME`. `CategoryIcon` loses `name`; `CategorySpending.icon/colour` become required; `WalletMovement.categoryName` stays. `posting-world`'s `post` supplies a default category per type unless the test passes one.

- [ ] **Step 1: Write the failing tests**
  - movement-category: "refuses an expense, income, transfer or conversion without a category, writing nothing".
  - import: "reports a movement without category".
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the per-task check and `npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit** `git add server components app lib; git commit -m "feat(categories)!: every movement carries one category"`

---

### Task 19 (Cierre): Verify

- [ ] **Step 1:** `npm test`, `npm run test:db`, `npx tsc --noEmit`, `npm run lint`. Expected: all pass.
- [ ] **Step 2:** Ask before `npm run build` if a dev server is running; then run it. Expected: the build completes, `/l/[ledgerId]/categories` and `/journal` included.
- [ ] **Step 3: Commit** any fix with its test, `git commit -m "fix: ..."`.

### Phase 5 user check

No database step. Old books still cannot save; if the user wants a clean database, they empty or recreate it themselves (never the agent), losing every book in it, and `npm run db:migrate` runs again after asking.

- [ ] The user tries: export a book to Excel and import the file; categories and each movement's category come back.
