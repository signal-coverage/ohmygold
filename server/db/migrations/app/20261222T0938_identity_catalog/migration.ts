#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6be0813ea8f72876e988e050cb5ddf2c4223d37e679f4b9f965d22692ea3eefc/contract';
import endContract from '../../snapshots/6be0813ea8f72876e988e050cb5ddf2c4223d37e679f4b9f965d22692ea3eefc/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  rawSql,
  sql,
} from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql, a deliberate project decision: the spec requires database-enforced
// invariants that the contract language cannot express). Steps after the planned operations:
//   - ledger_currency_in_scope(): a ledger may reference a currency only if it is in the system
//     catalog (ledgerId IS NULL) or custom to that same ledger. A composite FK cannot express
//     "same ledger OR null", so a trigger enforces it (Review Focus 7).
// Unreleased migrations are amended in place; after editing, re-run `node migration.ts` to re-emit ops.json.
export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'account',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('currencyId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('isSystem', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('openedAt', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('parentId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('OPEN'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('subtype', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'account_currency_required_f3efd002',
            sql`"kind" NOT IN ('ASSET', 'LIABILITY') OR "currencyId" IS NOT NULL`,
          ),
          checkExpression(
            'account_kind_check_e2ed83e3',
            sql`"kind" IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')`,
          ),
          checkExpression(
            'account_not_own_parent_c40989a5',
            sql`"parentId" IS NULL OR "parentId" <> "id"`,
          ),
          checkExpression('account_status_check_32214e16', sql`"status" IN ('OPEN', 'CLOSED')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'currency',
        columns: [
          col('code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ledgerId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('scale', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('currency_code_present_4857207b', sql`btrim("code") <> ''`),
          checkExpression('currency_kind_check_5ee518cd', sql`"kind" IN ('FIAT', 'CRYPTO')`),
          checkExpression('currency_scale_range_41482951', sql`"scale" >= 0 AND "scale" <= 18`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'exchange_rate',
        columns: [
          col('baseCurrencyId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('effectiveAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('quoteCurrencyId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rate', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sourceType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('supersedesId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'exchange_rate_distinct_pair_37c0337f',
            sql`"baseCurrencyId" <> "quoteCurrencyId"`,
          ),
          checkExpression('exchange_rate_positive_c2c4c0b8', sql`"rate" > 0`),
          checkExpression(
            'exchange_rate_sourceType_check_a5b1911b',
            sql`"sourceType" IN ('MANUAL', 'IMPORTED', 'API')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ledger',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('functionalCurrencyId', 'uuid', {
            notNull: true,
            codecRef: { codecId: 'pg/uuid@1' },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lastSeq', 'numeric', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/unboundedint@1' },
          }),
          col('lockedThrough', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sourceExportCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('timezone', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('ledger_status_check_aef30f3b', sql`"status" IN ('ACTIVE', 'ARCHIVED')`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ledger_member',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('displayCurrencyId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('role', 'text', {
            notNull: true,
            default: lit('OWNER'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'ledger_member_role_check_61370bc4',
            sql`"role" IN ('OWNER', 'EDITOR', 'VIEWER')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'account',
        constraint: 'account_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'currency',
        constraint: 'currency_ledgerId_code_key',
        columns: ['ledgerId', 'code'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'exchange_rate',
        constraint: 'exchange_rate_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ledger_member',
        constraint: 'ledger_member_ledgerId_userId_key',
        columns: ['ledgerId', 'userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'account',
        index: 'account_currencyId_idx_807c74e9',
        columns: ['currencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'account',
        index: 'account_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'account',
        index: 'account_ledgerId_parentId_idx_985f2ded',
        columns: ['ledgerId', 'parentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'currency',
        index: 'currency_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'currency',
        index: 'currency_system_code_key_95c83a02',
        columns: ['code'],
        extras: { where: sql`"ledgerId" IS NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'exchange_rate',
        index: 'exchange_rate_baseCurrencyId_idx_d8782e01',
        columns: ['baseCurrencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'exchange_rate',
        index: 'exchange_rate_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'exchange_rate',
        index: 'exchange_rate_ledgerId_supersedesId_idx_9c92bba9',
        columns: ['ledgerId', 'supersedesId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'exchange_rate',
        index: 'exchange_rate_quoteCurrencyId_idx_a2755aa5',
        columns: ['quoteCurrencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger',
        index: 'ledger_functionalCurrencyId_idx_e1701ecf',
        columns: ['functionalCurrencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_member',
        index: 'ledger_member_displayCurrencyId_idx_561cc802',
        columns: ['displayCurrencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ledger_member',
        index: 'ledger_member_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'account',
        foreignKey: {
          name: 'account_currencyId_fkey',
          columns: ['currencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'account',
        foreignKey: {
          name: 'account_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'account',
        foreignKey: {
          name: 'account_ledgerId_parentId_fkey',
          columns: ['ledgerId', 'parentId'],
          references: { schema: 'public', table: 'account', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'currency',
        foreignKey: {
          name: 'currency_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'exchange_rate',
        foreignKey: {
          name: 'exchange_rate_baseCurrencyId_fkey',
          columns: ['baseCurrencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'exchange_rate',
        foreignKey: {
          name: 'exchange_rate_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'exchange_rate',
        foreignKey: {
          name: 'exchange_rate_ledgerId_supersedesId_fkey',
          columns: ['ledgerId', 'supersedesId'],
          references: { schema: 'public', table: 'exchange_rate', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'exchange_rate',
        foreignKey: {
          name: 'exchange_rate_quoteCurrencyId_fkey',
          columns: ['quoteCurrencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger',
        foreignKey: {
          name: 'ledger_functionalCurrencyId_fkey',
          columns: ['functionalCurrencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_member',
        foreignKey: {
          name: 'ledger_member_displayCurrencyId_fkey',
          columns: ['displayCurrencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ledger_member',
        foreignKey: {
          name: 'ledger_member_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      rawSql({
        id: 'function.ledger_currency_in_scope',
        label: 'Create function ledger_currency_in_scope()',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: 'ledger_currency_in_scope' } },
        precheck: [],
        execute: [
          { description: 'create or replace the currency scope guard', sql: "CREATE OR REPLACE FUNCTION public.ledger_currency_in_scope() RETURNS trigger\nLANGUAGE plpgsql AS $fn$\nDECLARE\n  scope_ledger uuid;\n  col text;\n  cur uuid;\nBEGIN\n  scope_ledger := CASE TG_TABLE_NAME\n    WHEN 'ledger' THEN (to_jsonb(NEW) ->> 'id')::uuid\n    ELSE (to_jsonb(NEW) ->> 'ledgerId')::uuid\n  END;\n  FOREACH col IN ARRAY TG_ARGV LOOP\n    cur := (to_jsonb(NEW) ->> col)::uuid;\n    IF cur IS NOT NULL AND NOT EXISTS (\n      SELECT 1 FROM public.currency c\n      WHERE c.id = cur AND (c.\"ledgerId\" IS NULL OR c.\"ledgerId\" = scope_ledger)\n    ) THEN\n      RAISE EXCEPTION 'currency % is not available to ledger %', cur, scope_ledger\n        USING ERRCODE = 'foreign_key_violation', COLUMN = col, TABLE = TG_TABLE_NAME;\n    END IF;\n  END LOOP;\n  RETURN NEW;\nEND\n$fn$" },
        ],
        postcheck: [],
      }),
      rawSql({
        id: 'trigger.ledger.ledger_currency_in_scope',
        label: 'Guard currency scope on ledger',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'checkConstraint', name: 'ledger_currency_in_scope', table: 'ledger' } },
        precheck: [],
        execute: [
          { description: 'drop any previous version', sql: "DROP TRIGGER IF EXISTS ledger_currency_in_scope ON public.ledger" },
          { description: 'create the guard', sql: "CREATE TRIGGER ledger_currency_in_scope BEFORE INSERT OR UPDATE OF \"functionalCurrencyId\" ON public.ledger FOR EACH ROW EXECUTE FUNCTION public.ledger_currency_in_scope('functionalCurrencyId')" },
        ],
        postcheck: [],
      }),
      rawSql({
        id: 'trigger.ledger_member.ledger_member_currency_in_scope',
        label: 'Guard currency scope on ledger_member',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'checkConstraint', name: 'ledger_member_currency_in_scope', table: 'ledger_member' } },
        precheck: [],
        execute: [
          { description: 'drop any previous version', sql: "DROP TRIGGER IF EXISTS ledger_member_currency_in_scope ON public.ledger_member" },
          { description: 'create the guard', sql: "CREATE TRIGGER ledger_member_currency_in_scope BEFORE INSERT OR UPDATE OF \"displayCurrencyId\" ON public.ledger_member FOR EACH ROW EXECUTE FUNCTION public.ledger_currency_in_scope('displayCurrencyId')" },
        ],
        postcheck: [],
      }),
      rawSql({
        id: 'trigger.exchange_rate.exchange_rate_currency_in_scope',
        label: 'Guard currency scope on exchange_rate',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'checkConstraint', name: 'exchange_rate_currency_in_scope', table: 'exchange_rate' } },
        precheck: [],
        execute: [
          { description: 'drop any previous version', sql: "DROP TRIGGER IF EXISTS exchange_rate_currency_in_scope ON public.exchange_rate" },
          { description: 'create the guard', sql: "CREATE TRIGGER exchange_rate_currency_in_scope BEFORE INSERT OR UPDATE OF \"baseCurrencyId\", \"quoteCurrencyId\" ON public.exchange_rate FOR EACH ROW EXECUTE FUNCTION public.ledger_currency_in_scope('baseCurrencyId', 'quoteCurrencyId')" },
        ],
        postcheck: [],
      }),
      rawSql({
        id: 'trigger.account.account_currency_in_scope',
        label: 'Guard currency scope on account',
        operationClass: 'additive',
        target: { id: 'postgres', details: { schema: 'public', objectType: 'checkConstraint', name: 'account_currency_in_scope', table: 'account' } },
        precheck: [],
        execute: [
          { description: 'drop any previous version', sql: "DROP TRIGGER IF EXISTS account_currency_in_scope ON public.account" },
          { description: 'create the guard', sql: "CREATE TRIGGER account_currency_in_scope BEFORE INSERT OR UPDATE OF \"currencyId\" ON public.account FOR EACH ROW EXECUTE FUNCTION public.ledger_currency_in_scope('currencyId')" },
        ],
        postcheck: [],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
