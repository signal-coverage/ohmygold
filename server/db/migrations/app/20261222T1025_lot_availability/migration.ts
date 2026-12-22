#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/07d8b70f33e491338e9e3adba7b9e6fcb7762041d341a0084d1d486f70fa86fc/contract';
import startContract from '../../snapshots/07d8b70f33e491338e9e3adba7b9e6fcb7762041d341a0084d1d486f70fa86fc/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract';
import endContract from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql, sql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql; rides this migration because a migration needs a real contract change).
// Review findings fixed here: validators run with the table owner's rights so RLS cannot blind them (a deferred
// check runs at COMMIT under whatever app.ledger_id holds then), the sealing transaction id is stamped by the
// database, and lots get identity, currency and lifecycle guards. Unreleased migrations are amended in place;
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

const DEFINER = 'SECURITY DEFINER SET search_path = pg_catalog, public';

const hardening = [
  // The validators read other rows (entry postings, accounts, currencies, the ledger). Under RLS an INVOKER function
  // only sees the current scope, so a client that changed app.ledger_id before COMMIT could blind the balance check.
  // RLS is not FORCEd, so the owner sees every row.
  hardeningStep('function.validators_security_definer', 'Run the validators with the owner rights', 'posting', [
    ['balance check', `ALTER FUNCTION public.ledger_check_entry_balanced() ${DEFINER}`],
    ['posting validator', `ALTER FUNCTION public.ledger_validate_posting() ${DEFINER}`],
    ['operation stamp', `ALTER FUNCTION public.ledger_stamp_operation() ${DEFINER}`],
    ['currency scope guard', `ALTER FUNCTION public.ledger_currency_in_scope() ${DEFINER}`],
  ]),
  // Sealing compares a posting's transaction with the entry's: only the database may say which transaction that is.
  hardeningStep('trigger.journal_entry.journal_entry_stamp', 'Stamp journal_entry.createdTxid', 'journal_entry', [
    [
      'create the stamp',
      `CREATE OR REPLACE FUNCTION public.ledger_stamp_entry() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  NEW."createdTxid" := pg_current_xact_id();
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS journal_entry_stamp ON public.journal_entry'],
    ['create the trigger', 'CREATE TRIGGER journal_entry_stamp BEFORE INSERT ON public.journal_entry FOR EACH ROW EXECUTE FUNCTION public.ledger_stamp_entry()'],
  ]),
  // A voided lot is final; heldSince joins the immutable columns.
  hardeningStep('function.ledger_guard_lot', 'Replace function ledger_guard_lot()', 'lot', [
    [
      'replace the lot guard',
      `CREATE OR REPLACE FUNCTION public.ledger_guard_lot() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.voided THEN
    RAISE EXCEPTION 'a voided lot is final' USING ERRCODE = 'check_violation', TABLE = 'lot';
  END IF;
  IF (NEW.id, NEW."ledgerId", NEW."accountId", NEW."currencyId", NEW."acquiredAt", NEW."heldSince", NEW."qtyInitial",
      NEW."unitCostFunctional", NEW."sourcePostingId", NEW."createdAt", NEW."createdBy")
     IS DISTINCT FROM
     (OLD.id, OLD."ledgerId", OLD."accountId", OLD."currencyId", OLD."acquiredAt", OLD."heldSince", OLD."qtyInitial",
      OLD."unitCostFunctional", OLD."sourcePostingId", OLD."createdAt", OLD."createdBy") THEN
    RAISE EXCEPTION 'only qtyRemaining, costRemainingFunctional and voided may change on a lot'
      USING ERRCODE = 'check_violation', TABLE = 'lot';
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
  ]),
  // A lot lives in an ASSET account, in that account's currency, and is born from a posting of that same account.
  // Parent rows that do not exist are skipped so the foreign key reports the real problem.
  hardeningStep('function.ledger_validate_lot', 'Create function ledger_validate_lot()', 'lot', [
    [
      'create the lot validator',
      `CREATE OR REPLACE FUNCTION public.ledger_validate_lot() RETURNS trigger
LANGUAGE plpgsql ${DEFINER} AS $fn$
DECLARE
  account_kind text;
  account_currency uuid;
  posting_account uuid;
BEGIN
  SELECT a.kind, a."currencyId" INTO account_kind, account_currency
    FROM public.account a WHERE a.id = NEW."accountId" AND a."ledgerId" = NEW."ledgerId";
  IF FOUND THEN
    IF account_kind <> 'ASSET' THEN
      RAISE EXCEPTION 'a lot can only be held by an ASSET account' USING ERRCODE = 'check_violation', TABLE = 'lot';
    END IF;
    IF account_currency IS DISTINCT FROM NEW."currencyId" THEN
      RAISE EXCEPTION 'a lot must be in the currency of its account' USING ERRCODE = 'check_violation', TABLE = 'lot';
    END IF;
    SELECT p."accountId" INTO posting_account
      FROM public.posting p WHERE p.id = NEW."sourcePostingId" AND p."ledgerId" = NEW."ledgerId";
    IF FOUND AND posting_account <> NEW."accountId" THEN
      RAISE EXCEPTION 'a lot must come from a posting of its own account' USING ERRCODE = 'check_violation', TABLE = 'lot';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS lot_validate ON public.lot'],
    ['create the validator', 'CREATE TRIGGER lot_validate BEFORE INSERT ON public.lot FOR EACH ROW EXECUTE FUNCTION public.ledger_validate_lot()'],
  ]),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumnWithTemporaryDefault({
        schema: 'public',
        table: 'lot',
        column: 'heldSince',
        type: 'timestamptz(3)',
        temporaryDefault: sql`'epoch'`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_held_since_not_before_acquired_cc66d069',
        expression: sql`"heldSince" >= "acquiredAt"`,
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
