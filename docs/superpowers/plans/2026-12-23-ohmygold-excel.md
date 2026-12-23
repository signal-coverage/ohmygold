# OhMyGold Plan 6: Excel Import and Export

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `.xlsx` format that exports a ledger, serves as the downloadable template, and imports into a new ledger (preview, then commit, optionally replacing the current ledger by archiving it), with exact decimals, rule-version pinning, corruption detection and import records (spec section 12, P1.1).

**Architecture:** The application layer owns a format-neutral `WorkbookData` model and three use cases (`exportLedger`, `previewImport`, `importWorkbook`) plus `buildTemplate`. The `.xlsx` bytes are an infrastructure concern (`server/infrastructure/excel/`: writer and reader with hard limits). Import replays the file's operations through the existing posting and reversal paths into a brand-new ledger, so every rule, trigger and lot calculation is applied again and the regenerated journal is compared with the file's `Journal` sheet. HTTP transfer uses route handlers, not tRPC.

**Tech Stack:** TypeScript, Vitest 4, Zod 4, `exceljs` (decision 1), Prisma 8 RC, Next 16 route handlers.

**Spec:** `docs/superpowers/specs/2026-12-22-ohmygold-ledger-design.md` (sections 6 "Audit and import records", 10, 12, 13). Previous plans: 1 to 5.

## Plan series

1 to 5 done. 6. **This plan.**

## Global Constraints

- Accounting correctness > data integrity > classification > features > aesthetics. The workbook is a **copy**, never a verifiable backup (spec section 12); the UI and the `Instructions` sheet say so.
- Money is exact: amounts and rates are **text cells**; the reader rejects a numeric money cell that cannot round-trip to the same decimal text, and exported text cells that start with `=`, `+`, `-` or `@` get a leading `'` (undone by the reader, tested both ways). No JS `number` for money anywhere.
- Formulas are never evaluated: a cell that holds a formula is an import error. `.xlsx` only, no macros (`.xlsm`, `.xls` rejected by signature and extension), file size at most 5 MiB, at most 20,000 rows per sheet and 10 sheets, decompressed size capped (zip bomb), no external links.
- `server/domain/` stays pure. `server/application/` may import only `@/server/domain`, `zod` and `node:*` (hashing uses `node:crypto`). `exceljs` may be imported only from `server/infrastructure/excel/`. Architecture tests enforce it.
- Import creates **new ids in a new ledger**, never restores ids (copy semantics). Original `recordedAt` and creator are kept as provenance columns only.
- Strict TDD, conventional commits, no AI attribution, English for code, comments, SQL, docs and UI copy. Never read `.env*`. Run from `cd "C:/Users/Nico/Desktop/ohmygold"`; `npm test`, `npm run test:db`, `npm run test:ui`, `npx eslint .`, `npx tsc --noEmit`, `next build`.
- Any contract change: `npm run db:emit`, a migration, the matrix in `server/db/migrations.db.test.ts`. Read `.claude/skills/prisma-8/references/` and `server/db/README.md` first. Never reset a database.

## Decisions this plan makes (flag them in review)

1. **`exceljs`** reads and writes the format (multiple sheets, text cells, data validations, no macros). Cost if wrong: it is large and less actively maintained than alternatives; the adapter is isolated so it can be swapped.
2. **The Operations sheet is machine-first.** One row per operation: `Key` (`OP-n`), `Type`, `EffectiveAt`, `Description`, `ExternalRef`, `EvidenceRef`, `Reverses` (a key), `Supersedes` (a key), `RuleVersion`, `Payload` (JSON text of the validated command with account and operation ids replaced by local keys and **explicit rates**), `OriginalRecordedAt`, `OriginalCreatedBy`, plus human-readable `Summary`. Only `Payload`, the links and the dates drive the import; `Summary` is informational. This keeps splits and every operation type expressible without a column explosion. Cost if wrong: hand-authoring rows is harder; the template's example rows and `Instructions` sheet document it.
3. **Import is a replay in `seq` order** through `postInTx` and `reverseInTx` with the file's explicit rates, so rules, lots and triggers all re-run. Because the rule version is pinned (`ruleVersion` in `Meta` and per row), a different version is rejected in this plan.
4. **Verification.** After replay and before commit, balances per account (native and functional) of the regenerated journal must equal the file's `Journal` sheet totals; any difference rejects the whole import with a per-account report. The `Meta` sheet also carries the source audit head hash, informational only.
5. **Preview = real replay, rolled back.** The unit of work gets a `dryRun` run option: the transaction runs fully and rolls back at the end. Preview therefore uses the real rules and database checks and persists nothing. The result lists the same report an import would produce.
6. **Replace is two steps, not one transaction** (the unit of work is scoped to one ledger and RLS keys on one ledger id). Step 1 imports into the new ledger and commits. Step 2 locks the old ledger, checks the preview-time `ledgerId` and `lastSeq` still match, archives it, and records the import. If step 2 fails, both ledgers stay active and the user is told nothing was replaced. Nothing is ever deleted. Cost if wrong: a window where both ledgers exist, which is safe; the spec's "one transaction" is unreachable without a cross-ledger unit of work.
7. **Tags** have no table yet: the `Tags` sheet is exported with its header only and ignored on import (documented in `Instructions`), so the format already matches the spec.
8. **Duplicate import** (same `fileHash` in an `ImportRecord` the user can see) is a warning in the preview, not a block.

## Review Focus

- A numeric money cell such as `0.1` stored as a double, `1E+21` or `12345678901234567890` must be rejected with sheet and cell, never imported.
- A text cell such as `=HYPERLINK(...)` in a description must survive a round trip as text and never be a formula in the exported file.
- Round trip: export then import must reproduce every account's native and functional balance, every reversal as a pair, every correction link, lot quantities and the net worth bridge.
- A tampered `Journal` total, an unknown local key, a duplicate key, a reversal of a reversal, a missing rate and a future `ruleVersion` must each reject with a pointed message.
- A 5 MiB-plus file, a zip bomb, an `.xlsm`, a renamed `.csv` and an empty file must be refused before parsing sheets.
- Replace with a ledger that changed after the preview must not archive anything.
- A double click on Import must not create two ledgers or archive twice.

## File structure

- `server/application/workbook/` (`schema.ts` sheets, columns, version; `model.ts` `WorkbookData`; `errors.ts` `WorkbookError` with `{ sheet, row?, column?, message }[]`; `keys.ts` local-key maps; tests).
- `server/application/use-cases/` (`export-ledger.ts`, `build-template.ts`, `import-workbook.ts`, `preview-import.ts`).
- `server/infrastructure/excel/` (`writer.ts`, `reader.ts`, `limits.ts`, tests).
- `server/api/routers/workbook.ts`, `app/api/workbook/{template,export,preview,import}/route.ts`.
- UI: `app/(app)/l/[ledgerId]/import-export/` and `app/(app)/templates/` with components under their route folders.

---

## Part A: Format model

### Task A1: Schema, model and errors

**Files:** create `server/application/workbook/{schema,model,errors,keys}.ts` and tests.

**Interfaces:**
- Produces: `WORKBOOK_SCHEMA_VERSION = 1`; `SHEETS` (`Meta`, `Currencies`, `Accounts`, `Categories`, `Rates`, `Operations`, `Tags`, `Journal`, `Instructions`) each with ordered column names; `interface WorkbookData { meta: { schemaVersion: number; exportCode: string; functionalCurrency: string; timezone: string; ruleVersion: number; exportedAt: string; auditHead?: { seq: number; hash: string } }; currencies: CurrencyRow[]; accounts: AccountRow[]; categories: AccountRow[]; rates: RateRow[]; operations: OperationRow[]; journal: JournalRow[] }`, every row carrying `at: { sheet: string; row: number }` for error reporting; `class WorkbookError extends ApplicationError` (code `WORKBOOK_INVALID`) with `issues: { sheet; row?; column?; message }[]`; `escapeCell(text): string` and `unescapeCell(text): string` (formula-injection guard, exact inverse); `localKey(prefix, n)`.
- Accounts sheet holds ASSET and LIABILITY and EQUITY accounts; Categories holds INCOME and EXPENSE accounts (a category is an account, spec 6), both with `Key`, `Parent` (key), `Name`, `Kind`, `Subtype`, `Currency`, `OpenedAt`, `Status`, `System` (flag, systemKey).

- [ ] Tests: `escapeCell`/`unescapeCell` round trip for `=1+1`, `+1`, `-1`, `@a`, tabs, empty and already-escaped text; `WorkbookError` aggregates issues; column order is stable (snapshot of the names, not of rendering).
- [ ] Commit `feat(application): define the workbook model and its error type`.

---

## Part B: Export, template, writer and reader

### Task B1: `exportLedger`

**Files:** create `export-ledger.ts` and test.

**Interfaces:** `exportLedger(deps, { ledgerId, actor }): Promise<{ data: WorkbookData; filename: string }>` in a `REPEATABLE_READ_READ_ONLY` read run. Rows come from `accounts.info()`, `rates.all()`, `operations.all()`, `entries.all()`, `ledgers.get()` and the audit head. Each operation's `Payload` is its stored command with ids replaced by local keys and rates made explicit from the entry's postings; reversals are exported as their own `Operations` rows with `Reverses` set; `Journal` rows are per account (`AccountKey`, `Currency`, `Native`, `Functional`) totals of all entries as of export. Provenance: `OriginalRecordedAt`/`OriginalCreatedBy` come from the operation (or its original provenance when it is a correction). `exportCode` is a fresh uuid.

- [ ] Tests: a ledger with income, conversion, expense, a reversal and a correction exports pairs (never netted), every id in a payload is a key defined in the sheets, rates are explicit, journal totals equal `computeBalances`, a non-member is rejected, an archived ledger exports.
- [ ] Commit `feat(application): export a ledger to the workbook model`.

### Task B2: Template and writer

**Files:** create `build-template.ts`, `server/infrastructure/excel/{writer,limits}.ts` and tests (a `*.test.ts` for pure parts and `*.db.test.ts` is not needed).

**Interfaces:** `buildTemplate(): WorkbookData` (empty, with an `Instructions` sheet text and two example rows per sheet marked `EXAMPLE`); `writeWorkbook(data: WorkbookData, opts?: { template?: boolean }): Promise<Uint8Array>` producing `.xlsx` with all money, rate and key cells as text, dates as ISO text, dropdown data validations (kinds, statuses, operation types, currency codes from the `Currencies` sheet) and frozen header rows.

- [ ] Add `exceljs`. Tests: the bytes reopen with `exceljs` and every money cell is a string; a description starting with `=` is stored escaped; the template has validations on `Kind`, `Type`, `Status`; the file has no macros and no external links.
- [ ] Commit `feat(infrastructure): write the workbook and the template as xlsx`.

### Task B3: Reader with limits

**Files:** create `reader.ts` and tests.

**Interfaces:** `readWorkbook(bytes: Uint8Array, filename: string): Promise<WorkbookData>` throwing `WorkbookError` with sheet and cell. Order of checks: extension and ZIP signature, size, decompressed-size cap and entry count, sheet count, row caps, then parsing. Formula cells, numeric money cells that do not round-trip, unknown sheets, missing required sheets and columns, duplicate keys and a `schemaVersion` other than 1 are errors with cell references.

- [ ] Tests (fixtures built in memory with `exceljs`): the Review Focus input list above, plus a happy-path round trip with `writeWorkbook`.
- [ ] Commit `feat(infrastructure): read the workbook with hard limits`.

---

## Part C: Import

### Task C1: Dry-run option and import records

**Files:** modify `ports.ts` (`RunOptions.dryRun?: boolean`; `LedgerTx.imports: { add(rec): Promise<void>; byFileHash(hash): Promise<ImportRecord[]> }`), `memory-store.ts`, `store-contract.ts`, `unit-of-work.ts`, a new `store/imports.ts`, and the contract if `import_record` needs an RLS policy or grant (check `server/db/contract.prisma` and the migration matrix first).

**Interfaces:** `ImportRecord = { id, exportCode, fileHash, importedAt: Date, resultingLedgerId, createdBy }`. A `dryRun` run executes `fn` in a write transaction and rolls it back even on success, returning `fn`'s result.

- [ ] Tests (both stores): a dry run returns its result and leaves counts, `lastSeq`, audit and ledger rows unchanged; a failed dry run propagates the same error as a real run; `imports.add` then `byFileHash` round-trips and a stranger does not see the record.
- [ ] Commit `feat(application): add dry runs and import records`.

### Task C2: `importWorkbook` (new ledger)

**Files:** create `import-workbook.ts`, `preview-import.ts` and tests; modify `create-ledger.ts` only if it needs to accept `sourceExportCode`.

**Interfaces:**
- `previewImport(deps, { actor, data: WorkbookData, fileHash: string, name: string, replaceLedgerId?: string }): Promise<ImportPreview>` where `ImportPreview = { ok: boolean; issues: WorkbookIssue[]; summary: { accounts: number; operations: number; reversals: number; rates: number; entries: number }; balances: { accountKey: string; currency: string; native: string; functional: string }[]; warnings: { code: "ALREADY_IMPORTED"; importedAt: string }[]; target?: { ledgerId: string; lastSeq: string } }` (dry run, nothing persisted).
- `importWorkbook(deps, { actor, data, fileHash, name, ledgerId: string (client id), mode: "new" } ): Promise<{ ledgerId: string; replayed: boolean }>`; same `ledgerId` and `fileHash` twice replays.
- Replay order: currencies, accounts and categories (parents first), rates (superseded links remapped), operations by file order; reversals through `reverseInTx` with the file's date, corrections through `postInTx` with the `supersedes` link. The new ledger is created with the file's functional currency and timezone, `sourceExportCode = exportCode`, and one audit row `LEDGER_IMPORTED` that stores the file hash and counts (not the cells).

- [ ] Tests (in-memory world): happy path reproduces balances and lots; each Review Focus rejection returns issues with sheet and row and persists nothing; `ruleVersion` mismatch rejects; a tampered `Journal` total rejects with the account named; the same file twice warns; `replayed` on the same client ledger id.
- [ ] Add DB-tier tests for a large synthetic file (2,000 operations) to confirm the interactive transaction timeout holds or is raised for imports; record the measured time in the ledger.
- [ ] Commit `feat(application): import a workbook into a new ledger`.

### Task C3: Replace mode

**Files:** create `replace-ledger.ts` (name: `importAndReplace`) and tests.

**Interfaces:** `importAndReplace(deps, { actor, data, fileHash, name, ledgerId, replace: { ledgerId: string; expectedLastSeq: string }, confirm: true }): Promise<{ ledgerId: string; archivedLedgerId?: string; replaced: boolean }>`: runs C2, then a write run on the old ledger that checks `lastSeq` equals `expectedLastSeq` and the actor is OWNER, archives it (existing `archiveLedger` semantics, audit row `LEDGER_REPLACED`) and is idempotent.

- [ ] Tests: success archives the old ledger and keeps both readable; a changed `lastSeq` returns `replaced: false` with the new ledger active and the old untouched; a repeated call archives once; `confirm: false` is a `ValidationError`; a non-owner cannot replace.
- [ ] Commit `feat(application): replace a ledger by importing into a new one`.

### Task C4: Round trip on the real database

**Files:** create `server/infrastructure/excel/round-trip.db.test.ts`.

- [ ] Build a rich ledger through the use cases (the `bootstrapLedger` world), `exportLedger`, `writeWorkbook`, `readWorkbook`, `importWorkbook` into a new ledger on the embedded database; assert equal native and functional balances per account, equal lot quantities, equal reversal and correction structure, a clean `runIntegrityCheck` on the copy, and equal `getNetWorthBridge` for the same range. Then flip one money cell in the bytes and assert rejection.
- [ ] Commit `test(infrastructure): prove the workbook round trip on the database`.

---

## Part D: Transport and screens

### Task D1: Route handlers and API

**Files:** create `server/api/routers/workbook.ts` (`workbook.imports.list` for the current ledger), `app/api/workbook/{template,export,preview,import}/route.ts`.

**Interfaces:** `GET /api/workbook/template` (any signed-in user), `GET /api/workbook/export?ledgerId=`, `POST /api/workbook/preview` and `POST /api/workbook/import` (multipart: `file`, `name`, `ledgerId` (client uuid), optional `replaceLedgerId`, `expectedLastSeq`, `confirm`). Each authenticates with Clerk, enforces the size cap before reading the body fully (`Content-Length` and a streaming limit), computes the SHA-256 of the bytes, maps `WorkbookError` to `422` with the issues and `ApplicationError` through the existing mapping, and sets `Content-Disposition` and `Cache-Control: no-store`.

- [ ] Read `node_modules/next/dist/docs/` for route handlers and body limits first. Tests with a mocked `auth()` and the in-memory deps: unauthenticated is 401; oversize is 413 without parsing; non-member is 403; a good file previews and imports; the same import request twice replays.
- [ ] Commit `feat(api): serve template, export, preview and import over HTTP`.

### Task D2: Screens

**Files:** `app/(app)/templates/`, `app/(app)/l/[ledgerId]/import-export/` with `components/{ExportCard,TemplateCard,ImportWizard,PreviewReport,IssueTable,ReplaceConfirm}/`, following the UI conventions of Plan 5.

- [ ] Tests (jsdom, mocked fetch): the wizard goes file, preview report, confirm; issues render as sheet, row, column and message; the already-imported warning shows the date; Replace requires typing the current ledger's name and sends `expectedLastSeq`; a failed replace explains that both ledgers are active; Import disables after the first click; the page states that the workbook is a copy and not a backup and that the checksum detects corruption, not authenticity; VIEWER can export but not import; Import is hidden for an archived ledger as a replace target.
- [ ] Commit `feat(ui): add the import and export screens`.

---

## Final review and finish

- [ ] Whole-branch review on the most capable model, one fix pass.
- [ ] Update `server/db/README.md` and the root `README.md` (format, limits, copy semantics, manual steps).

## Carried forward (not in this plan)

Importing a file with another `ruleVersion` (rule migration), restating into another functional currency, bank-statement import (CSV), tags, templates per operation type, import progress for very large files.
