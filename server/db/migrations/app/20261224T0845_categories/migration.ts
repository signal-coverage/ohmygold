#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/09ebc9caf8645130b3a8a6d107fdf68652a4713671a2119ff693b86a1a32d31d/contract';
import endContract from '../../snapshots/09ebc9caf8645130b3a8a6d107fdf68652a4713671a2119ff693b86a1a32d31d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/22fa6a9d4dec1c7936446c849c97d6cbb2ebdebb4f82b6c6852a3ddd08b9264b/contract';
import startContract from '../../snapshots/22fa6a9d4dec1c7936446c849c97d6cbb2ebdebb4f82b6c6852a3ddd08b9264b/contract.json' with { type: 'json' };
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

// HARDENING (hand-authored rawSql, see README). New tables get no privileges by default. A category keeps its type, and a
// label keeps its operation: only the columns listed here may change.
const APP = 'ohmygold_app';

const grants = rawSql({
  id: 'grant.ohmygold_app.categories',
  label: 'Grant the application role its privileges on categories',
  operationClass: 'additive',
  target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: 'category' } },
  precheck: [],
  execute: [
    { description: 'SELECT and INSERT', sql: `GRANT SELECT, INSERT ON category, movement_category TO ${APP}` },
    { description: 'UPDATE on category limited to its mutable columns', sql: `GRANT UPDATE (name, icon, colour, status) ON category TO ${APP}` },
    { description: 'UPDATE on movement_category limited to the category', sql: `GRANT UPDATE ("categoryId") ON movement_category TO ${APP}` },
  ],
  postcheck: [],
});

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'category',
        columns: [
          col('colour', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('icon', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('category_status_check_18712dfb', sql`"status" IN ('ACTIVE', 'DELETED')`),
          checkExpression(
            'category_type_check_de266f05',
            sql`"type" IN ('EXPENSE', 'INCOME', 'TRANSFER', 'CONVERSION')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'movement_category',
        columns: [
          col('categoryId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('operationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['operationId'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'category',
        constraint: 'category_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'category',
        index: 'category_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'movement_category',
        index: 'movement_category_ledgerId_categoryId_idx_abdbe9da',
        columns: ['ledgerId', 'categoryId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'movement_category',
        index: 'movement_category_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'movement_category',
        index: 'movement_category_ledgerId_operationId_idx_78d5843a',
        columns: ['ledgerId', 'operationId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'category',
        foreignKey: {
          name: 'category_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'movement_category',
        foreignKey: {
          name: 'movement_category_ledgerId_categoryId_fkey',
          columns: ['ledgerId', 'categoryId'],
          references: { schema: 'public', table: 'category', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'movement_category',
        foreignKey: {
          name: 'movement_category_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'movement_category',
        foreignKey: {
          name: 'movement_category_ledgerId_operationId_fkey',
          columns: ['ledgerId', 'operationId'],
          references: { schema: 'public', table: 'operation', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'category' }),
      this.enableRowLevelSecurity({ schema: 'public', table: 'movement_category' }),
      this.createRlsPolicy({
        schema: 'public',
        table: 'category',
        policy: {
          naming: { kind: 'wire', prefix: 'category_isolation', hash: 'e315beec' },
          tableName: 'category',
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
        table: 'movement_category',
        policy: {
          naming: { kind: 'wire', prefix: 'movement_category_isolation', hash: 'e315beec' },
          tableName: 'movement_category',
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
