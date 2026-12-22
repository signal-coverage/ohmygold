#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract';
import endContract from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract';
import startContract from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, rawSql, sql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql; rides this migration because a migration needs a real contract change).
// Write-side guarantees Prisma does not model: grants and triggers. Unreleased migrations are amended in place;
// re-run `node migration.ts` after editing.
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

const hardening = [
  hardeningStep('grant.ledger.rate_settings', 'Let the application role change the rate settings', 'ledger', [
    ['grant', 'GRANT UPDATE ("defaultRateSource", "rateMaxAgeDays") ON public.ledger TO ohmygold_app'],
  ]),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'account',
        column: col('systemKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ledger',
        column: col('defaultRateSource', 'text', {
          notNull: true,
          default: lit('MANUAL'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ledger',
        column: col('rateMaxAgeDays', 'int4', {
          notNull: true,
          default: lit(7),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addRequiredColumnToEmptyTable({
        schema: 'public',
        table: 'posting',
        column: 'position',
        type: 'int4',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'account',
        constraint: 'account_system_key_matches_flag_4cd80fd8',
        expression: sql`"isSystem" = ("systemKey" IS NOT NULL)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'journal_entry',
        constraint: 'journal_entry_reversal_shape_8d3f30cd',
        expression: sql`("kind" = 'REVERSAL') = ("reversesEntryId" IS NOT NULL)`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ledger',
        constraint: 'ledger_default_rate_source_present_c10ce0d7',
        expression: sql`btrim("defaultRateSource") <> ''`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ledger',
        constraint: 'ledger_rate_max_age_positive_1bf3bed8',
        expression: sql`"rateMaxAgeDays" > 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'operation',
        constraint: 'operation_not_self_referencing_84ecd6b5',
        expression: sql`"reversesOperationId" IS DISTINCT FROM "id" AND "supersedesOperationId" IS DISTINCT FROM "id"`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_amount_non_zero_58721313',
        expression: sql`"amount" <> 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_position_non_negative_f43e8efc',
        expression: sql`"position" >= 0`,
      }),
      this.addUnique({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_entryId_position_key',
        columns: ['entryId', 'position'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'account',
        index: 'account_system_key_key_9b3ffa36',
        columns: ['ledgerId', 'systemKey'],
        extras: { where: sql`"systemKey" IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'journal_entry',
        index: 'journal_entry_reverses_key_b0a87a85',
        columns: ['reversesEntryId'],
        extras: { where: sql`"reversesEntryId" IS NOT NULL`, unique: true },
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
