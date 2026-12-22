#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/35540b97fde1bb176d6a3166d6b04a2f69c6ea76fd46a734e44c3d7370d20943/contract';
import startContract from '../../snapshots/35540b97fde1bb176d6a3166d6b04a2f69c6ea76fd46a734e44c3d7370d20943/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/761c767f812f5161a9178226d64d07dcc4a2a20528d507556e2fc43af3a6b33d/contract';
import endContract from '../../snapshots/761c767f812f5161a9178226d64d07dcc4a2a20528d507556e2fc43af3a6b33d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql, sql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql; see the journal migration for why it rides a planned migration).
// Lots are derived records: only their remaining quantity, remaining cost and voided flag ever change, and a lot is
// voided, never removed. Unreleased migrations are amended in place; re-run `node migration.ts` after editing.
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
  hardeningStep('function.ledger_guard_lot', 'Create function ledger_guard_lot()', 'lot', [
    [
      'create or replace the lot guard',
      `CREATE OR REPLACE FUNCTION public.ledger_guard_lot() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF (NEW.id, NEW."ledgerId", NEW."accountId", NEW."currencyId", NEW."acquiredAt", NEW."qtyInitial",
      NEW."unitCostFunctional", NEW."sourcePostingId", NEW."createdAt", NEW."createdBy")
     IS DISTINCT FROM
     (OLD.id, OLD."ledgerId", OLD."accountId", OLD."currencyId", OLD."acquiredAt", OLD."qtyInitial",
      OLD."unitCostFunctional", OLD."sourcePostingId", OLD."createdAt", OLD."createdBy") THEN
    RAISE EXCEPTION 'only qtyRemaining, costRemainingFunctional and voided may change on a lot'
      USING ERRCODE = 'check_violation', TABLE = 'lot';
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS lot_guard ON public.lot'],
    ['create the guard', 'CREATE TRIGGER lot_guard BEFORE UPDATE ON public.lot FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_lot()'],
  ]),
  // A lot is voided, never removed. (ledger_reject_mutation() was created by the journal migration.)
  hardeningStep('trigger.lot.lot_never_removed', 'Reject DELETE and TRUNCATE on lot', 'lot', [
    ['drop any previous row trigger', 'DROP TRIGGER IF EXISTS lot_no_delete ON public.lot'],
    ['reject DELETE', 'CREATE TRIGGER lot_no_delete BEFORE DELETE ON public.lot FOR EACH ROW EXECUTE FUNCTION public.ledger_reject_mutation()'],
    ['drop any previous statement trigger', 'DROP TRIGGER IF EXISTS lot_no_truncate ON public.lot'],
    ['reject TRUNCATE', 'CREATE TRIGGER lot_no_truncate BEFORE TRUNCATE ON public.lot FOR EACH STATEMENT EXECUTE FUNCTION public.ledger_reject_mutation()'],
  ]),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_cost_non_negative_423e7bd5',
        expression: sql`"costRemainingFunctional" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_empty_has_no_cost_028e70f0',
        expression: sql`"qtyRemaining" > 0 OR "costRemainingFunctional" = 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_initial_positive_7dc9957a',
        expression: sql`"qtyInitial" > 0 AND "unitCostFunctional" >= 0`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_qty_within_initial_cb6c9a6d',
        expression: sql`"qtyRemaining" >= 0 AND "qtyRemaining" <= "qtyInitial"`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_voided_is_empty_05d64ad8',
        expression: sql`NOT "voided" OR "qtyRemaining" = 0`,
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
