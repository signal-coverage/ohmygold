#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract';
import endContract from '../../snapshots/5fe8709817d19f99642fb0b488a2a536775449efc9dbd112d7c192b58185ae28/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract';
import startContract from '../../snapshots/7861b8859db96f2853c3b62187b1b348fc63ab3c6210d59c59d2b7017ff5fbd6/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, rawSql, sql } from '@prisma/orm-postgres/migration';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

// The query builder over the END contract; it connects lazily, so building it here opens no connection.
const { sql: db, contract } = postgres({ contract: contractFromJson<End>(endContract) });

// System currency catalog (ledgerId NULL). The application role cannot insert these rows, so they are seeded here.
// Ids are fixed so every environment shares them. Seeding rides this migration because a data-only migration would
// start and end at the same contract hash, which Prisma rejects.
const SYSTEM_CURRENCIES = [
  { id: '541fc762-355c-4101-8d2b-4700e930ee2f', code: 'ARS', name: 'Argentine Peso', kind: 'FIAT', scale: 2 },
  { id: 'ec2d4c26-3134-42ba-9ef2-12fb6e892a99', code: 'USD', name: 'US Dollar', kind: 'FIAT', scale: 2 },
  { id: 'b9942892-8bb9-4870-a696-59f0a049fcc6', code: 'EUR', name: 'Euro', kind: 'FIAT', scale: 2 },
  { id: '3d82090e-9cdb-4c82-be0c-5cbefee00657', code: 'BRL', name: 'Brazilian Real', kind: 'FIAT', scale: 2 },
  { id: 'ad9cbadb-7bde-423d-8db0-0b7c812fde23', code: 'USDC', name: 'USD Coin', kind: 'CRYPTO', scale: 6 },
  { id: '9f97d580-f22a-45e8-a34e-9982e2840a2f', code: 'USDT', name: 'Tether', kind: 'CRYPTO', scale: 6 },
  { id: '80e68b5e-80bd-4d80-873b-600d7bd7caf6', code: 'BTC', name: 'Bitcoin', kind: 'CRYPTO', scale: 8 },
  { id: 'e9c6e1ef-0e7f-493e-bfac-96fbb4a0d360', code: 'ETH', name: 'Ether', kind: 'CRYPTO', scale: 18 },
] as const;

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
  // Seq allocation protocol (the application bumps ledger.lastSeq first, then inserts the entry with that value): the
  // database makes the counter gap-free and monotonic, and ties every entry to it.
  hardeningStep('trigger.journal_entry.journal_entry_seq', 'Tie journal_entry.seq to the ledger counter', 'journal_entry', [
    ['create the validator', `CREATE OR REPLACE FUNCTION public.ledger_validate_entry_seq() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  current_seq numeric;
BEGIN
  SELECT "lastSeq" INTO current_seq FROM public.ledger WHERE id = NEW."ledgerId";
  IF FOUND AND NEW.seq <> current_seq THEN
    RAISE EXCEPTION 'journal_entry.seq must equal the ledger counter (%), got %', current_seq, NEW.seq USING ERRCODE = 'check_violation', TABLE = 'journal_entry';
  END IF;
  RETURN NEW;
END
$fn$`],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS journal_entry_seq ON public.journal_entry'],
    ['create the trigger', 'CREATE TRIGGER journal_entry_seq BEFORE INSERT ON public.journal_entry FOR EACH ROW EXECUTE FUNCTION public.ledger_validate_entry_seq()'],
  ]),
  hardeningStep('function.ledger_guard_ledger.write_side', 'Guard the ledger counter and timezone', 'ledger', [
    ['replace the ledger guard', `CREATE OR REPLACE FUNCTION public.ledger_guard_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."lastSeq" <> 0 THEN
    RAISE EXCEPTION 'a new ledger starts with lastSeq 0' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."functionalCurrencyId" IS DISTINCT FROM OLD."functionalCurrencyId" THEN
    RAISE EXCEPTION 'ledger functional currency is immutable' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.timezone IS DISTINCT FROM OLD.timezone THEN
    PERFORM now() AT TIME ZONE NEW.timezone; -- raises invalid_parameter_value for an unknown zone
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.timezone IS DISTINCT FROM OLD.timezone
     AND EXISTS (SELECT 1 FROM public.operation o WHERE o."ledgerId" = OLD.id) THEN
    RAISE EXCEPTION 'ledger timezone cannot change once the ledger has operations' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."lastSeq" NOT IN (OLD."lastSeq", OLD."lastSeq" + 1) THEN
    RAISE EXCEPTION 'ledger.lastSeq moves forward by one at a time (% -> %)', OLD."lastSeq", NEW."lastSeq" USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  RETURN NEW;
END
$fn$`],
  ]),
  hardeningStep('trigger.journal_entry.journal_entry_not_empty', 'Reject entries without postings', 'journal_entry', [
    ['create the check', `CREATE OR REPLACE FUNCTION public.ledger_check_entry_not_empty() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF (SELECT count(*) FROM public.posting p WHERE p."entryId" = NEW.id) < 2 THEN
    RAISE EXCEPTION 'a journal entry needs at least two postings' USING ERRCODE = 'check_violation', TABLE = 'journal_entry';
  END IF;
  RETURN NULL;
END
$fn$`],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS journal_entry_not_empty ON public.journal_entry'],
    ['create the trigger', 'CREATE CONSTRAINT TRIGGER journal_entry_not_empty AFTER INSERT ON public.journal_entry DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ledger_check_entry_not_empty()'],
  ]),
  hardeningStep('trigger.account.account_parent', 'Reject account parent cycles', 'account', [
    ['create the guard', `CREATE OR REPLACE FUNCTION public.ledger_guard_account_parent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF NEW."parentId" IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    WITH RECURSIVE ancestors(id, "parentId") AS (
      SELECT a.id, a."parentId" FROM public.account a WHERE a.id = NEW."parentId" AND a."ledgerId" = NEW."ledgerId"
      UNION
      SELECT p.id, p."parentId" FROM public.account p JOIN ancestors s ON p.id = s."parentId" AND p."ledgerId" = NEW."ledgerId"
    )
    SELECT 1 FROM ancestors WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'account parent cycle' USING ERRCODE = 'check_violation', TABLE = 'account';
  END IF;
  RETURN NEW;
END
$fn$`],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS account_parent ON public.account'],
    ['create the trigger', 'CREATE TRIGGER account_parent BEFORE INSERT OR UPDATE OF "parentId" ON public.account FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_account_parent()'],
  ]),
  hardeningStep('trigger.currency.currency_code_scope', 'Keep ledger currency codes off the system catalog', 'currency', [
    ['create the guard', `CREATE OR REPLACE FUNCTION public.ledger_guard_currency_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF NEW."ledgerId" IS NOT NULL AND EXISTS (SELECT 1 FROM public.currency c WHERE c."ledgerId" IS NULL AND c.code = NEW.code) THEN
    RAISE EXCEPTION 'currency code % belongs to the system catalog', NEW.code USING ERRCODE = 'unique_violation', TABLE = 'currency';
  END IF;
  RETURN NEW;
END
$fn$`],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS currency_code_scope ON public.currency'],
    ['create the trigger', 'CREATE TRIGGER currency_code_scope BEFORE INSERT ON public.currency FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_currency_code()'],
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
      this.dataTransform(contract, 'seed-system-currencies', {
        run: () =>
          db.public.currency.insert(
            SYSTEM_CURRENCIES.map((c) => ({ id: c.id, code: c.code, name: c.name, kind: c.kind, scale: c.scale, createdBy: 'system' })),
          ),
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
