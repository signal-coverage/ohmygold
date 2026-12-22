#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/07d8b70f33e491338e9e3adba7b9e6fcb7762041d341a0084d1d486f70fa86fc/contract';
import endContract from '../../snapshots/07d8b70f33e491338e9e3adba7b9e6fcb7762041d341a0084d1d486f70fa86fc/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/761c767f812f5161a9178226d64d07dcc4a2a20528d507556e2fc43af3a6b33d/contract';
import startContract from '../../snapshots/761c767f812f5161a9178226d64d07dcc4a2a20528d507556e2fc43af3a6b33d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql, sql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql, see the journal migration for why it rides a planned migration).
// Application role and grants (spec section 6, "Integrity enforced in the database"). Row-level security is NOT
// here: Prisma verifies RLS and policies against the contract, so they are declared in contract.prisma (@@rls and
// policy_* blocks) and planned below. The policies name this role, so the role is created FIRST.
//
// - ohmygold_app is created NOLOGIN. Give it a password and LOGIN in the provisioning step, never in a migration
//   or the repository. If the migration role may not CREATE ROLE (some managed Postgres plans), create the role
//   beforehand: the DO block below only creates it when it is missing.
// - The role owns nothing, has no DELETE, TRUNCATE, REFERENCES or TRIGGER on any table, and may UPDATE only the
//   columns listed below. The append-only tables are SELECT and INSERT only.
// - Every ledger-scoped table is confined by RLS to `SET LOCAL app.ledger_id = '<uuid>'`; without it a query sees
//   nothing. The table owner (migrations, seeding) is not subject to RLS (FORCE ROW LEVEL SECURITY is not used).
// - New tables get no privileges by default: a migration that adds a table must GRANT and declare a policy.
// Unreleased migrations are amended in place; re-run `node migration.ts` after editing.
type Step = readonly [description: string, sql: string];

const hardeningStep = (id: string, label: string, table: string, steps: readonly Step[]) =>
  rawSql({
    id,
    label,
    operationClass: 'additive',
    target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: table } },
    precheck: [],
    execute: steps.map(([description, sqlText]) => ({ description, sql: sqlText })),
    postcheck: [],
  });

const APP = 'ohmygold_app';
const appendOnly = ['operation', 'journal_entry', 'posting', 'audit_log', 'exchange_rate', 'lot_consumption'];
const insertable = ['ledger', 'ledger_member', 'account', 'lot', 'balance_assertion', 'currency', 'import_record'];
const updatable: Record<string, string> = {
  ledger: 'name, timezone, "lockedThrough", status, "sourceExportCode", "lastSeq"',
  ledger_member: 'role, "displayCurrencyId"',
  account: 'name, "parentId", subtype, status',
  lot: '"qtyRemaining", "costRemainingFunctional", voided',
  balance_assertion: '"asOf", "nativeAmount", "evidenceRef"',
  currency: 'name',
};

const createRole = hardeningStep('role.ohmygold_app', 'Create the application role', 'ledger', [
  [
    'create the role when missing',
    `DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${APP}') THEN
    CREATE ROLE ${APP} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$do$`,
  ],
]);

const grants = hardeningStep('grant.ohmygold_app', 'Grant the application role its privileges', 'ledger', [
  ['revoke everything first so the result is exactly what follows', `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${APP}`],
  ['let the role see the public schema', `GRANT USAGE ON SCHEMA public TO ${APP}`],
  ['let the role see the prisma schema', `GRANT USAGE ON SCHEMA prisma TO ${APP}`],
  ['revoke prior access to the prisma tables', `REVOKE ALL ON ALL TABLES IN SCHEMA prisma FROM ${APP}`],
  ['let the runtime verify the contract signature', `GRANT SELECT ON prisma.signatures TO ${APP}`],
  ['append-only tables: SELECT and INSERT only', `GRANT SELECT, INSERT ON ${appendOnly.join(', ')} TO ${APP}`],
  ['mutable tables: SELECT and INSERT', `GRANT SELECT, INSERT ON ${insertable.join(', ')} TO ${APP}`],
  ...Object.entries(updatable).map(
    ([table, columns]): Step => [`UPDATE on ${table} limited to its mutable columns`, `GRANT UPDATE (${columns}) ON ${table} TO ${APP}`],
  ),
]);

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      createRole,
      this.createIndex({
        schema: 'public',
        table: 'ledger_member',
        index: 'ledger_member_userId_idx_a489d58a',
        columns: ['userId'],
      }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'account' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'audit_log' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'balance_assertion' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'currency' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'exchange_rate' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'import_record' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'journal_entry' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'ledger' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'ledger_member' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'lot' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'lot_consumption' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'operation' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'posting' }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'account',
        policy: {
          naming: { kind: 'wire', prefix: 'account_isolation', hash: 'e315beec' },
          tableName: 'account',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'audit_log',
        policy: {
          naming: { kind: 'wire', prefix: 'audit_log_isolation', hash: 'e315beec' },
          tableName: 'audit_log',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'balance_assertion',
        policy: {
          naming: { kind: 'wire', prefix: 'balance_assertion_isolation', hash: 'e315beec' },
          tableName: 'balance_assertion',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'currency',
        policy: {
          naming: { kind: 'wire', prefix: 'currency_isolation', hash: 'cc661880' },
          tableName: 'currency',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId" IS NULL OR "ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'exchange_rate',
        policy: {
          naming: { kind: 'wire', prefix: 'exchange_rate_isolation', hash: 'e315beec' },
          tableName: 'exchange_rate',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'import_record',
        policy: {
          naming: { kind: 'wire', prefix: 'import_record_isolation', hash: '517d602c' },
          tableName: 'import_record',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"resultingLedgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"resultingLedgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'journal_entry',
        policy: {
          naming: { kind: 'wire', prefix: 'journal_entry_isolation', hash: 'e315beec' },
          tableName: 'journal_entry',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'ledger',
        policy: {
          naming: { kind: 'wire', prefix: 'ledger_isolation', hash: 'eb15289e' },
          tableName: 'ledger',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`id::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`id::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'ledger',
        policy: {
          naming: { kind: 'wire', prefix: 'member_ledgers', hash: '1a5b9cdb' },
          tableName: 'ledger',
          namespaceId: 'public',
          operation: 'select',
          roles: ['ohmygold_app'],
          using: sql`EXISTS (SELECT 1 FROM public.ledger_member m WHERE m."ledgerId" = ledger.id AND m."userId" = current_setting('app.user_id', true))`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'ledger_member',
        policy: {
          naming: { kind: 'wire', prefix: 'ledger_member_isolation', hash: 'e315beec' },
          tableName: 'ledger_member',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'ledger_member',
        policy: {
          naming: { kind: 'wire', prefix: 'own_membership', hash: '2a64811a' },
          tableName: 'ledger_member',
          namespaceId: 'public',
          operation: 'select',
          roles: ['ohmygold_app'],
          using: sql`"userId" = current_setting('app.user_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'lot',
        policy: {
          naming: { kind: 'wire', prefix: 'lot_isolation', hash: 'e315beec' },
          tableName: 'lot',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'lot_consumption',
        policy: {
          naming: { kind: 'wire', prefix: 'lot_consumption_isolation', hash: 'e315beec' },
          tableName: 'lot_consumption',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'operation',
        policy: {
          naming: { kind: 'wire', prefix: 'operation_isolation', hash: 'e315beec' },
          tableName: 'operation',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'posting',
        policy: {
          naming: { kind: 'wire', prefix: 'posting_isolation', hash: 'e315beec' },
          tableName: 'posting',
          namespaceId: 'public',
          operation: 'all',
          roles: ['ohmygold_app'],
          using: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          withCheck: sql`"ledgerId"::text = current_setting('app.ledger_id', true)`,
          permissive: true,
        },
      }),
      grants,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
