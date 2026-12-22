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
| `journal` | Operation, entry, posting, lot, consumption, assertion, audit log, import record | Scope triggers (posting, lot). Append-only: `ledger_reject_mutation()` on UPDATE, DELETE and TRUNCATE for operation, journal_entry, posting, audit_log, exchange_rate, lot_consumption. Deferred `posting_entry_balanced`. `ledger_validate_posting()` (sealing, currency match, scale, rate, functional amount). `ledger_stamp_operation()` (`recordedAt := now()`, effective date vs. ledger timezone). Guards on ledger, account, currency |
| `lot_guards` | Lot `@@check` constraints | `ledger_guard_lot()` (immutable columns). Lots cannot be deleted or truncated |
| `lot_availability` | `Lot.heldSince` (+ check `heldSince >= acquiredAt`) | Balance, posting, operation and currency-scope validators become `SECURITY DEFINER` (RLS cannot blind them). `journal_entry_stamp` sets `createdTxid`. `ledger_guard_lot()` replaced: a voided lot is final, `heldSince` is immutable. `ledger_validate_lot()`: ASSET account, account currency, source posting of the same account |
| `write_side` | `Posting.position` (+ unique per entry, non-zero amount), `Account.systemKey` (+ `isSystem` iff key, unique per ledger), `Ledger.defaultRateSource` / `rateMaxAgeDays`, one reversal per entry, reversal shape and self-reference checks | `GRANT UPDATE` on the rate settings. `journal_entry_seq`: an entry's `seq` must equal `ledger.lastSeq`, which `ledger_guard` lets move by exactly +1 (the application bumps the counter first, under the ledger lock). Deferred `journal_entry_not_empty` (at least two postings). `account_parent` (no cycles). `ledger_guard` also freezes the timezone once the ledger has operations. `currency_code_scope` (a ledger currency cannot reuse a system code). Data: the system currency catalog (ARS, USD, EUR, BRL, USDC, USDT, BTC, ETH) is seeded by a `dataTransform` with fixed ids, because the application role cannot insert system currencies and a data-only migration would be a self-edge |
| `access_control` | `@@rls` + policies on 13 tables, `@@index([userId])` | Role `ohmygold_app` (first step). Grants (last step): SELECT/INSERT, plus column-limited UPDATE on mutable tables |

`migrations.db.test.ts` pins this matrix: the exact table list, the exact trigger list, RLS enabled everywhere, and that `ohmygold_app` holds only SELECT/INSERT (plus column UPDATE, never on append-only tables). **A new table or trigger fails that test until you add it there**, which is the point: a new table also needs a `GRANT` and a policy.

## Roles and provisioning

The application connects as `ohmygold_app` (`NOLOGIN`, no superuser, no `BYPASSRLS`). Migrations create the role but not its credentials. Provision the password and `LOGIN` out of band, per environment (never in a migration, never in the repo):

```sql
ALTER ROLE ohmygold_app WITH LOGIN PASSWORD '...';
```

The policies read `app.ledger_id` and `app.user_id`, so each request must open a transaction and set both with `SET LOCAL` (Plan 3 wires this). Migrations run as the owner role, never as `ohmygold_app`.

## Tests

| Command | Scope |
| --- | --- |
| `npm test` | Domain only. Fast, no database. Runs in the pre-commit hook. |
| `npm run test:db` | Every `*.db.test.ts`: constraints, triggers, RLS, grants, migration hygiene. |

By default `test:db` uses an embedded Postgres (`@prisma/dev`, PGlite). It is a single-connection superuser server, so tests switch roles with `SET LOCAL ROLE` inside a transaction (never session-level `SET ROLE`), and the harness grants the dev server's own bookkeeping schema to `ohmygold_app`. That shim is embedded-only.

Set `TEST_DATABASE_URL` to run against a real Postgres. The harness creates a random database and drops it afterwards. Run it that way before the first deploy.

`migrations.db.test.ts` checks that the migrations apply cleanly and `prisma db verify --strict` finds no drift, that `contract.json`/`contract.d.ts` equal a fresh emit, that migrations form one chain, and that no snapshot is orphaned.

## Conventions

- Money is `numeric(38,18)`, read as decimal text. Never a JS `number`.
- Every foreign key is `ON DELETE RESTRICT`. Ledger-scoped children use composite keys `(ledgerId, id)`.
- Validator functions that read other rows are `SECURITY DEFINER SET search_path = pg_catalog, public`: an INVOKER function only sees the caller's RLS scope, and a deferred check runs at COMMIT under whatever `app.ledger_id` holds then. RLS is not `FORCE`d, so the owner sees every row.
- Connection strings come from the process environment only.
- Migrations and the emitted contract are LF (see `.gitattributes`). Prisma hashes JSON, but diffs and review stay clean.
- When patching `migration.ts` with a script, use a replacer function (`() => text`): `String.prototype.replace` interprets `$'` and `` $` `` in SQL such as `$fn$`.
