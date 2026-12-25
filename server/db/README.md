# Database (`server/db`)

PostgreSQL schema, managed contract-first with Prisma 8. The domain (`server/domain`) never imports from here.

| Path | What it is |
| --- | --- |
| `contract.prisma` | The source of truth for tables, constraints, RLS declarations and policies. |
| `contract.json`, `contract.d.ts` | Emitted artifacts. Committed. Never edit by hand. |
| `migrations/app/<name>/` | One migration: `migration.ts` (authored), `migration.json` (`from`, `to`, `migrationHash`), `ops.json`. |
| `migrations/app/refs/db.json` | The `db` ref: the contract hash the next `migration plan` starts from. |
| `migrations/snapshots/<hash>/` | The contract at each hash referenced by a migration. No orphans allowed. |
| `client.ts` | `createDb(url)`: the runtime client. |
| `testing/` | The test harness (embedded Postgres by default). |

## Workflow

```bash
npm run db:emit                                   # contract.prisma -> contract.json + contract.d.ts
npx prisma migration plan --name <what_changed>   # offline; starts from the db ref
npx prisma migration ref set db <migration dir>   # advance the db ref to the new migration
# edit migrations/app/<dir>/migration.ts if hardening SQL is needed (see below)
node server/db/migrations/app/<dir>/migration.ts  # self-emit: refreshes ops.json and the hash
npm run db:migrate                                # apply to DATABASE_URL
npm run test:db                                   # the migrations test verifies drift
```

CLI commands need *some* `DATABASE_URL` even when offline. Any value works for `emit` and `plan`.

- The first migration was planned `--from @empty`. Later ones start from the `db` ref.
- An **unreleased** migration can be amended in place. Re-run its `migration.ts` afterwards, or you get `MIGRATION.HASH_MISMATCH`.
- A released migration is never edited. Add a new one.

## Hardening lives in `rawSql`, and rides a real contract change

Prisma models columns, constraints, indexes, RLS and policies. It does **not** model triggers, functions, roles or grants, so those are hand-written `rawSql` steps inside `migration.ts`.

Two traps:

1. **Self-edge.** A migration whose start and end contract hashes are equal is rejected (`MIGRATION.CONTRACT_SPACE_VIOLATION`). Hardening cannot get a migration of its own. It is appended to a migration that has a real contract change (as in `journal`, `lot_guards`).
2. **Post-apply verification.** Prisma verifies the schema after applying. Hand-written RLS fails with `MIGRATION.SCHEMA_VERIFY_FAILED`, so RLS is declared in the contract (`@@rls`, `policy_*`). Only the role and the grants are `rawSql`. A `rawSql` step's `target.details.objectType` must be one of the closed list (we use `'table'`).

Never run `prisma db update` on a hardened database: it reconciles to the contract and knows nothing about triggers or grants. Move databases forward with `db migrate` only. Never reset or drop a database to fix a migration problem; author the migration that moves it forward.

## Hardening matrix

| Migration | Contract change | `rawSql` hardening |
| --- | --- | --- |
| `identity_catalog` | Ledger, member, currency, rate, account | `ledger_currency_in_scope()` scope triggers: a currency is a system currency or custom to the same ledger |
| `journal` | Operation, entry, posting, lot, consumption, assertion, audit log, import record | Scope triggers (posting, lot). Append-only: `ledger_reject_mutation()` on UPDATE, DELETE and TRUNCATE for operation, journal_entry, posting, audit_log, exchange_rate, lot_consumption. Deferred `posting_entry_balanced`. `ledger_validate_posting()` (sealing, currency match, scale, rate, functional amount). `ledger_stamp_operation()` (`recordedAt := now()`, effective date = the UTC day of `effectiveAt`; see `drop_timezone`). Guards on ledger, account, currency |
| `lot_guards` | Lot `@@check` constraints | `ledger_guard_lot()` (immutable columns). Lots cannot be deleted or truncated |
| `lot_availability` | `Lot.heldSince` (+ check `heldSince >= acquiredAt`) | Balance, posting, operation and currency-scope validators become `SECURITY DEFINER` (RLS cannot blind them). `journal_entry_stamp` sets `createdTxid`. `ledger_guard_lot()` replaced: a voided lot is final, `heldSince` is immutable. `ledger_validate_lot()`: ASSET account, account currency, source posting of the same account |
| `write_side` | `Posting.position` (+ unique per entry, non-zero amount), `Account.systemKey` (+ `isSystem` iff key, unique per ledger), `Ledger.defaultRateSource` / `rateMaxAgeDays`, one reversal per entry, reversal shape and self-reference checks | `GRANT UPDATE` on the rate settings. `journal_entry_seq`: an entry's `seq` must equal `ledger.lastSeq`, which `ledger_guard` lets move by exactly +1 (the application bumps the counter first, under the ledger lock). Deferred `journal_entry_not_empty` (at least two postings). `account_parent` (no cycles). `currency_code_scope` (a ledger currency cannot reuse a system code). Data: the system currency catalog (ARS, USD, EUR, BRL, USDC, USDT, BTC, ETH) is seeded by a `dataTransform` with fixed ids, because the application role cannot insert system currencies and a data-only migration would be a self-edge |
| `import_lookup` | `import_record`: index on `fileHash`, policy `member_imports` (SELECT the records of any ledger the user is a member of, so an import into a new ledger can warn about a repeated file) | None |
| `access_control` | `@@rls` + policies on 13 tables, `@@index([userId])` | Role `ohmygold_app` (first step). Grants (last step): SELECT/INSERT, plus column-limited UPDATE on mutable tables |
| `drop_timezone` | Drops `Ledger.timezone` (destructive) | Replaces `ledger_stamp_operation()` (`effectiveDate = (effectiveAt AT TIME ZONE 'UTC')::date`) and `ledger_guard_ledger()` (no timezone to freeze) |
| `categories` | `Category` and `MovementCategory` (the category of an operation), `@@rls` + policies | Grants for both: SELECT/INSERT, plus UPDATE on `category` (`name`, `icon`, `colour`, `status`) and `movement_category` (`categoryId`) |
| `unvalued_postings` | Drops the check `posting.rate > 0` | Replaces `ledger_validate_posting()`: sealing, account currency match and the currency's amount scale only. It no longer reads the ledger or checks `functionalAmount` and `rate`. The balance trigger is unchanged |
| `per_currency_balance` | Drops `lot` and `lot_consumption` (destructive) | Replaces `ledger_guard_currency()` without the lots, drops `ledger_guard_lot()` and `ledger_validate_lot()`, and replaces `ledger_check_entry_balanced()` (declared `SECURITY DEFINER` again): the amounts of an entry must net to zero in each currency separately, whatever its `functionalAmount` |
| `drop_exchange_rates` | Drops `exchange_rate` and the posting columns `functionalAmount`, `rate`, `rateSource`, `rateId`, `rateEffectiveAt`, `rateOrigin` (destructive) | Replaces `ledger_guard_currency()` without the rates, now `SECURITY DEFINER` (a currency's scale is frozen by an account, a posting or a ledger). The triggers, grants and policy of `exchange_rate` go with the table |
| `drop_ledger_valuation_settings` | Drops the ledger columns `functionalCurrencyId`, `defaultRateSource`, `rateMaxAgeDays` and their checks, and `ledger_member.displayCurrencyId` (destructive) | Drops the triggers `ledger_currency_in_scope` and `ledger_member_currency_in_scope` before their columns. Replaces `ledger_guard_ledger()` (only the `lastSeq` rules remain) and `ledger_guard_currency()` (a currency's scale is frozen by an account or a posting), both `SECURITY DEFINER` as before. The column `UPDATE` grants go with the columns |

`migrations.db.test.ts` pins this matrix: the exact table list, the exact trigger list, RLS enabled everywhere, and that `ohmygold_app` holds only SELECT/INSERT (plus column UPDATE, never on append-only tables). **A new table or trigger fails that test until you add it there**, which is the point: a new table also needs a `GRANT` and a policy.

## Dates and times

The books have no timezone. `effectiveAt` is the date and time the user typed, stored as if it were UTC, and `effectiveDate` is its day. System timestamps (`recordedAt`, audit, import) are real instants. "Now", for comparisons with `effectiveAt`, is the wall clock of the caller, sent by the browser in the `x-wall-clock` header (`server/api/wall-clock.ts`); without it, UTC.

Rows stored before `drop_timezone` keep what they had: a real instant in `effectiveAt` and a day computed in the ledger's old timezone. The journal is append-only, so they are not rewritten, and they now show in UTC.

## Roles and provisioning

The application connects as `ohmygold_app` (`NOLOGIN`, no superuser, no `BYPASSRLS`). Migrations create the role but not its credentials. Provision the password and `LOGIN` out of band, per environment (never in a migration, never in the repo):

```sql
ALTER ROLE ohmygold_app WITH LOGIN PASSWORD '...';
```

The policies read `app.ledger_id` and `app.user_id`, so each request must open a transaction and set both with `SET LOCAL` (the unit of work does this, see "Write side"). Migrations run as the owner role, never as `ohmygold_app`.

## Tests

| Command | Scope |
| --- | --- |
| `npm test` | Domain and application (use cases over the in-memory store). Fast, no database. Runs in the pre-commit hook. |
| `npm run test:db` | Every `*.db.test.ts`: constraints, triggers, RLS, grants, migration hygiene, the Prisma store, the use cases end to end. |
| `TEST_DATABASE_URL=... npm run test:db` | Tier 2: also runs the concurrency tests, which need a real server (see "Write side"). |

By default `test:db` uses an embedded Postgres (`@prisma/dev`, PGlite). It is a single-connection superuser server, so tests switch roles with `SET LOCAL ROLE` inside a transaction (never session-level `SET ROLE`), and the harness grants the dev server's own bookkeeping schema to `ohmygold_app`. That shim is embedded-only.

Set `TEST_DATABASE_URL` to run against a real Postgres. The harness creates a random database and drops it afterwards. Run it that way before the first deploy.

`migrations.db.test.ts` checks that the migrations apply cleanly and `prisma db verify --strict` finds no drift, that `contract.json`/`contract.d.ts` equal a fresh emit, that migrations form one chain, and that no snapshot is orphaned.

## Write side

Use cases (`server/application/use-cases`) talk to persistence only through the `UnitOfWork` port. `server/infrastructure/prisma` implements it; `server/application/testing/memory-store.ts` is a fake that passes the same contract suite (`runStoreContract`), so a use case test is a real statement about behaviour, not about a mock.

### Unit of work

`uow.run({ ledgerId, actor, mode }, fn, opts?)` is one database transaction:

1. Assume the application role and set `app.user_id` / `app.ledger_id`, so RLS applies exactly as in production.
2. Check the actor is a member (`NotAMemberError`); a VIEWER cannot `write` (`ForbiddenError`).
3. `write` locks the ledger row (`FOR NO KEY UPDATE`), so writes to one ledger are serialized (R16). `create` is for a ledger that does not exist yet: nobody is a member, so it takes an advisory lock on the id instead. `read` locks nothing and writes nothing.
4. `opts.isolation: "REPEATABLE_READ_READ_ONLY"` gives a read one consistent snapshot; the integrity check uses it.
5. `opts.dryRun` runs everything, fires the deferred triggers (`SET CONSTRAINTS ALL IMMEDIATE`) and rolls back; the import preview uses it.

Deadlocks and serialization failures (40P01, 40001) re-run the whole unit, up to three more times. A constraint failure is mapped to `StoreConstraintError` (`sqlState` attached), including the ones a deferred trigger raises at COMMIT.

### Lock and sequence protocol

The ledger row is the only lock. Under it a use case reads what it needs, plans in the pure domain, and writes. `ledgers.bumpSeq()` moves `lastSeq` by one and returns the new value; the entry must be inserted with that `seq` (a trigger enforces `entry.seq = ledger.lastSeq`), so seq has no gaps. The audit chain head is read under the same lock, so the hash chain is linear. The deferred triggers (entry balance, at least two postings) are checked at COMMIT: a use case that gets it wrong fails there and leaves nothing behind.

`operation.recordedAt` is set by a trigger from the database clock (R17); the application cannot backdate it. The audit row's `at` comes from the injected application clock.

### Idempotency contract

- Every posting carries an `idempotencyKey`, unique per ledger. Sending the same key and payload again returns the original result with `replayed: true` and writes nothing. The same key with another payload is an `IdempotencyConflictError`.
- `createLedger` is keyed by the client-chosen ledger id. A replay needs membership.
- `reverseOperation` takes its own key. `correctOperation` posts the replacement under the key it was given and the reversal under `reversal:<key>`; a replay must match the operation it supersedes.
- Replays are decided inside the unit, under the lock, so ten concurrent identical calls create one operation.

### Read side and API

- Reports are pure functions of one snapshot: `readReport` loads the ledger in a single `REPEATABLE READ` read-only transaction (any member, archived ledgers included) and the domain computes from it. They never lock and never write.
- `recordedUpTo` reproduces what the ledger said at a recording time (R18). Without `asOf`, a report is also dated at `recordedUpTo`; with neither, at now. Entries dated after that instant are future and stay out of balances and net worth (R17) but remain in the journal and statements.
- A holding with no usable rate is listed in `unvalued` and the report is `complete: false`.
- Cash flow takes a reversal back out of the side of the entry it reverses; realized FX from a conversion still counts as inflow or outflow (decision 7).
- tRPC (`server/api`): every data procedure is `protectedProcedure`; a non-member gets FORBIDDEN, never an empty report. Application and domain errors keep their message and map to a tRPC code; database errors (`STORE_CONSTRAINT`, `STORE_INVARIANT`) become a generic 500 and a concurrency failure says only "try again". Money crosses the wire as decimal text and instants as ISO strings (no superjson).
- Running it: set `DATABASE_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in the environment, then `npm run dev`. `proxy.ts` protects pages (sign-in and sign-up stay public) and leaves `/api` to answer 401 as JSON.

### Test tiers

| Tier | How | Covers |
| --- | --- | --- |
| 0 | `npm test` | Domain and every use case over the in-memory store. |
| 1 | `npm run test:db` | The store contract and the use cases end to end (`end-to-end.db.test.ts`) on the embedded Postgres, as `ohmygold_app`. |
| 2 | `TEST_DATABASE_URL=postgres://... npm run test:db` | `concurrency.db.test.ts`: overlapping transactions (20 concurrent postings, 10 identical keys) and the lock test in `spike.db.test.ts`. The embedded server serves one connection, so these are skipped without a real server. |

Tier 2 needs a role that can `CREATE DATABASE`: the harness creates a uniquely named database, migrates it, and drops it afterwards. Run it before the first deploy.

## Excel workbook

One `.xlsx` format serves the export, the template and the import (spec section 12). The format lives in `server/application/workbook` and knows nothing about files; `server/infrastructure/excel` turns it into bytes and back, and is the only place that imports exceljs.

### Format

The file is written in Spanish: sheet names, column headers, dropdown values, account subtypes, the `Sistema` column, the field names of `Información`, the keys an export or the template makes up (`CTA-1`, `CAT-1`, `OP-1`) and the `EJEMPLO-` prefix of the template's example rows. The code uses English ids, and `workbook/schema.ts` maps them; only the field names and codes inside the `Datos` JSON stay in English in the file. Keys are free text: an import accepts whatever a person chose.

| Sheet | Content |
| --- | --- |
| `Información` | Layout version, export code, functional currency, rule version, date, end of the source's audit trail (informational). |
| `Monedas` | The currencies the file may use. They must match the system catalog. |
| `Cuentas` | Every account, income and expense ones included. `Sistema` marks the ones every ledger owns; expenses and incomes post to `Gastos` and `Ingresos`. |
| `Categorías` | The labels of the movements, one list per type, deleted ones included. They are not accounts. |
| `Operaciones` | One row per operation, in the order they were recorded. `Datos` is the command as JSON, with local keys instead of ids. Reversals are rows of their own. `Categoría` is the movement's current category: required on an expense, income, transfer and conversion, blank on the rest (a reversal takes its original's). `Orden de lotes` is empty. |
| `Control` | Totals per account and currency that the import must reproduce. |
| `Etiquetas`, `Instrucciones` | Ignored by the import. |

Every cell is text. Money never passes through an Excel number: a numeric cell is accepted only when its double is exactly the decimal written in the file (0.5 is, 0.1 is not). Text that starts with `=`, `+`, `-` or `@` is stored with a leading `'`, which the reader removes; a plain negative number (`-50.25`) is stored as it is. Formulas are refused.

### Limits

| What | Limit | Where |
| --- | --- | --- |
| File | 5 MiB, `.xlsx` without macros or external links | `excel/limits.ts` |
| Content | 10 sheets, 20,000 rows per sheet, 500,000 cells, 64 MiB decompressed | `excel/limits.ts` |
| Text | 64 Mi characters in all cells together, a shared string counted once per cell that uses it | `excel/limits.ts` |
| Payloads | 16 Mi characters in all operations together | `workbook/parse-rows.ts` |
| Operations per HTTP import or preview | 5,000, counted before any is parsed | `server/api/workbook-http.ts` |
| Previews and imports at the same time | 1 per user and 3 per process, then 429 with `Retry-After` | `server/api/import-slots.ts` |
| Duration of those requests | 300 s | `maxDuration` in `app/api/workbook/{preview,import}/route.ts` |

The upload is refused by `Content-Length` and again while it is read, so an oversized body is never held in memory. An import took about 24 ms per operation on the embedded database (2,000 in 47 to 50 s): 5,000 should take about two minutes, and the 20,000 a file can hold would not fit in a request. Measure it on the real server before raising the limit. Next.js itself buffers up to 10 MB of a body before the route runs.

### Import

- **A copy, never a restore.** The import creates a new ledger, owned by whoever imports, with new ids, a new hash chain and one `LEDGER_IMPORTED` audit row. The original date of recording and author survive only as provenance columns.
- **A replay.** Each operation goes through the normal posting and reversal rules, in one `create` transaction. The resulting balances must equal the `Control` sheet, or everything rolls back. A file with another `ruleVersion` is refused.
- **The preview is the same replay, rolled back** (`dryRun`). It takes as long as the import and stores nothing.
- **Idempotent.** The client chooses the new ledger's id. The same id with the same file (SHA-256) returns the first result; with another file it is a conflict. The same file under a new id is allowed, with a warning in the preview.
- **Replace is two steps**, because a unit of work covers one ledger. The new ledger is imported and committed; then the old one is locked and archived, if its `lastSeq` is still the one the preview saw. Otherwise both stay active and the answer is `replaced: false`. `lastSeq` moves only with entries: accounts or settings changed meanwhile are not noticed.
- Not in the format: rates, members, the period lock and balance assertions. A file of an earlier layout version is refused and says so.

## Conventions

- Money is `numeric(38,18)`, read as decimal text. Never a JS `number`.
- Every foreign key is `ON DELETE RESTRICT`. Ledger-scoped children use composite keys `(ledgerId, id)`.
- Validator functions that read other rows are `SECURITY DEFINER SET search_path = pg_catalog, public`: an INVOKER function only sees the caller's RLS scope, and a deferred check runs at COMMIT under whatever `app.ledger_id` holds then. RLS is not `FORCE`d, so the owner sees every row.
- Connection strings come from the process environment only.
- Migrations and the emitted contract are LF (see `.gitattributes`). Prisma hashes JSON, but diffs and review stay clean.
- When patching `migration.ts` with a script, use a replacer function (`() => text`): `String.prototype.replace` interprets `$'` and `` $` `` in SQL such as `$fn$`.
