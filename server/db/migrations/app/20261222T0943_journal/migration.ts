#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/35540b97fde1bb176d6a3166d6b04a2f69c6ea76fd46a734e44c3d7370d20943/contract';
import endContract from '../../snapshots/35540b97fde1bb176d6a3166d6b04a2f69c6ea76fd46a734e44c3d7370d20943/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/6be0813ea8f72876e988e050cb5ddf2c4223d37e679f4b9f965d22692ea3eefc/contract';
import startContract from '../../snapshots/6be0813ea8f72876e988e050cb5ddf2c4223d37e679f4b9f965d22692ea3eefc/contract.json' with { type: 'json' };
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


// HARDENING (hand-authored rawSql; a deliberate project decision, because the spec requires database-enforced
// invariants that the contract language cannot express). Every step is idempotent (CREATE OR REPLACE /
// DROP ... IF EXISTS). Unreleased migrations are amended in place: after editing, run `node migration.ts`
// in this directory to re-emit ops.json and migration.json. Once released, hardening must ride a new
// contract change (Prisma rejects a migration whose start and end contracts are identical).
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
  // Currency scope: a posting or lot may use a system currency or one custom to its own ledger.
  // (ledger_currency_in_scope() was created by the identity_catalog migration.)
  ...(['posting', 'lot'] as const).map((table) =>
    hardeningStep(`trigger.${table}.${table}_currency_in_scope`, `Guard currency scope on ${table}`, table, [
      ['drop any previous version', `DROP TRIGGER IF EXISTS ${table}_currency_in_scope ON public.${table}`],
      [
        'create the guard',
        `CREATE TRIGGER ${table}_currency_in_scope BEFORE INSERT OR UPDATE OF "currencyId" ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.ledger_currency_in_scope('currencyId')`,
      ],
    ]),
  ),

  // Append-only tables (spec section 6): UPDATE, DELETE and TRUNCATE are rejected for every role, the owner
  // included. TRUNCATE ... CASCADE from a parent fires the statement trigger of each cascaded table too.
  hardeningStep('function.ledger_reject_mutation', 'Create function ledger_reject_mutation()', 'operation', [
    [
      'create or replace the mutation guard',
      `CREATE OR REPLACE FUNCTION public.ledger_reject_mutation() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'check_violation', TABLE = TG_TABLE_NAME;
END
$fn$`,
    ],
  ]),
  ...(['operation', 'journal_entry', 'posting', 'audit_log', 'exchange_rate', 'lot_consumption'] as const).map((table) =>
    hardeningStep(`trigger.${table}.${table}_append_only`, `Make ${table} append-only`, table, [
      ['drop any previous row trigger', `DROP TRIGGER IF EXISTS ${table}_no_update_delete ON public.${table}`],
      [
        'reject UPDATE and DELETE',
        `CREATE TRIGGER ${table}_no_update_delete BEFORE UPDATE OR DELETE ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.ledger_reject_mutation()`,
      ],
      ['drop any previous statement trigger', `DROP TRIGGER IF EXISTS ${table}_no_truncate ON public.${table}`],
      [
        'reject TRUNCATE',
        `CREATE TRIGGER ${table}_no_truncate BEFORE TRUNCATE ON public.${table} FOR EACH STATEMENT EXECUTE FUNCTION public.ledger_reject_mutation()`,
      ],
    ]),
  ),

  // Entry integrity (spec section 6 and rules R3, R4, R7, R17).
  // Balance: every journal entry sums to zero in functional currency, checked when the transaction commits.
  hardeningStep('function.ledger_check_entry_balanced', 'Create function ledger_check_entry_balanced()', 'posting', [
    [
      'create or replace the balance check',
      `CREATE OR REPLACE FUNCTION public.ledger_check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  total numeric;
BEGIN
  SELECT COALESCE(SUM("functionalAmount"), 0) INTO total FROM public.posting WHERE "entryId" = NEW."entryId";
  IF total <> 0 THEN
    RAISE EXCEPTION 'journal entry % is unbalanced: functional amounts sum to %', NEW."entryId", total
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  RETURN NULL;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS posting_entry_balanced ON public.posting'],
    [
      'create the deferred constraint trigger',
      'CREATE CONSTRAINT TRIGGER posting_entry_balanced AFTER INSERT ON public.posting DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.ledger_check_entry_balanced()',
    ],
  ]),

  // Sealing, currency match (R3), scale (R7) and the functional amount and rate snapshot (R4). Checks that depend
  // on a parent row that does not exist are skipped so the foreign key reports the real problem.
  hardeningStep('function.ledger_validate_posting', 'Create function ledger_validate_posting()', 'posting', [
    [
      'create or replace the posting validator',
      `CREATE OR REPLACE FUNCTION public.ledger_validate_posting() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  entry_txid xid8;
  account_kind text;
  account_currency uuid;
  currency_scale integer;
  currency_code text;
  functional_id uuid;
  functional_scale integer;
BEGIN
  SELECT e."createdTxid" INTO entry_txid
    FROM public.journal_entry e WHERE e.id = NEW."entryId" AND e."ledgerId" = NEW."ledgerId";
  IF FOUND AND entry_txid <> pg_current_xact_id() THEN
    RAISE EXCEPTION 'journal entry % is sealed: postings can only be added in the transaction that created it', NEW."entryId"
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;

  SELECT a.kind, a."currencyId" INTO account_kind, account_currency
    FROM public.account a WHERE a.id = NEW."accountId" AND a."ledgerId" = NEW."ledgerId";
  IF FOUND AND account_kind IN ('ASSET', 'LIABILITY') AND account_currency IS DISTINCT FROM NEW."currencyId" THEN
    RAISE EXCEPTION 'posting currency % does not match the currency of % account %', NEW."currencyId", account_kind, NEW."accountId"
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;

  SELECT c.scale, c.code INTO currency_scale, currency_code FROM public.currency c WHERE c.id = NEW."currencyId";
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT l."functionalCurrencyId", fc.scale INTO functional_id, functional_scale
    FROM public.ledger l JOIN public.currency fc ON fc.id = l."functionalCurrencyId" WHERE l.id = NEW."ledgerId";
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF round(NEW.amount, currency_scale) <> NEW.amount THEN
    RAISE EXCEPTION 'amount % has more than % decimals for currency %', NEW.amount, currency_scale, currency_code
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  IF round(NEW."functionalAmount", functional_scale) <> NEW."functionalAmount" THEN
    RAISE EXCEPTION 'functional amount % has more than % decimals', NEW."functionalAmount", functional_scale
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;

  IF NEW."currencyId" = functional_id THEN
    IF NEW.rate <> 1 OR NEW."functionalAmount" <> NEW.amount THEN
      RAISE EXCEPTION 'a posting in the functional currency must have rate 1 and functionalAmount = amount'
        USING ERRCODE = 'check_violation', TABLE = 'posting';
    END IF;
  ELSIF abs(NEW."functionalAmount" - NEW.amount * NEW.rate) > power(10::numeric, -functional_scale) THEN
    RAISE EXCEPTION 'functional amount % is not amount % x rate % within one minor unit', NEW."functionalAmount", NEW.amount, NEW.rate
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS posting_validate ON public.posting'],
    [
      'create the validator',
      'CREATE TRIGGER posting_validate BEFORE INSERT ON public.posting FOR EACH ROW EXECUTE FUNCTION public.ledger_validate_posting()',
    ],
  ]),

  // R17: effectiveDate is the local date of effectiveAt in the ledger timezone; recordedAt is always the database clock.
  hardeningStep('function.ledger_stamp_operation', 'Create function ledger_stamp_operation()', 'operation', [
    [
      'create or replace the operation stamp',
      `CREATE OR REPLACE FUNCTION public.ledger_stamp_operation() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  ledger_tz text;
BEGIN
  SELECT l.timezone INTO ledger_tz FROM public.ledger l WHERE l.id = NEW."ledgerId";
  IF FOUND AND NEW."effectiveDate" <> (NEW."effectiveAt" AT TIME ZONE ledger_tz)::date THEN
    RAISE EXCEPTION 'effectiveDate % is not the local date of % in %', NEW."effectiveDate", NEW."effectiveAt", ledger_tz
      USING ERRCODE = 'check_violation', TABLE = 'operation';
  END IF;
  NEW."recordedAt" := now();
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS operation_stamp ON public.operation'],
    [
      'create the stamp',
      'CREATE TRIGGER operation_stamp BEFORE INSERT ON public.operation FOR EACH ROW EXECUTE FUNCTION public.ledger_stamp_operation()',
    ],
  ]),

  // Immutable identity: Ledger.functionalCurrencyId, a valid IANA timezone, Account.currencyId and Account.ledgerId.
  hardeningStep('function.ledger_guard_ledger', 'Create function ledger_guard_ledger()', 'ledger', [
    [
      'create or replace the ledger guard',
      `CREATE OR REPLACE FUNCTION public.ledger_guard_ledger() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."functionalCurrencyId" IS DISTINCT FROM OLD."functionalCurrencyId" THEN
    RAISE EXCEPTION 'ledger functional currency is immutable' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.timezone IS DISTINCT FROM OLD.timezone THEN
    PERFORM now() AT TIME ZONE NEW.timezone; -- raises invalid_parameter_value for an unknown zone
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS ledger_guard ON public.ledger'],
    ['create the guard', 'CREATE TRIGGER ledger_guard BEFORE INSERT OR UPDATE ON public.ledger FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_ledger()'],
  ]),
  hardeningStep('function.ledger_guard_account', 'Create function ledger_guard_account()', 'account', [
    [
      'create or replace the account guard',
      `CREATE OR REPLACE FUNCTION public.ledger_guard_account() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."currencyId" IS DISTINCT FROM OLD."currencyId" OR NEW."ledgerId" IS DISTINCT FROM OLD."ledgerId" THEN
    RAISE EXCEPTION 'account currency and ledger are immutable' USING ERRCODE = 'check_violation', TABLE = 'account';
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS account_guard ON public.account'],
    ['create the guard', 'CREATE TRIGGER account_guard BEFORE UPDATE ON public.account FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_account()'],
  ]),

  // Currency catalog: system currencies (ledgerId IS NULL) are read-only; a custom currency keeps its owner and
  // cannot change scale once an account, posting, lot, ledger or rate uses it.
  hardeningStep('function.ledger_guard_currency', 'Create function ledger_guard_currency()', 'currency', [
    [
      'create or replace the currency guard',
      `CREATE OR REPLACE FUNCTION public.ledger_guard_currency() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD."ledgerId" IS NULL THEN
    RAISE EXCEPTION 'system catalog currency % is read-only', OLD.code USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW."ledgerId" IS DISTINCT FROM OLD."ledgerId" THEN
    RAISE EXCEPTION 'currency ledger is immutable' USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  IF NEW.scale IS DISTINCT FROM OLD.scale AND (
    EXISTS (SELECT 1 FROM public.account WHERE "currencyId" = OLD.id)
    OR EXISTS (SELECT 1 FROM public.posting WHERE "currencyId" = OLD.id)
    OR EXISTS (SELECT 1 FROM public.lot WHERE "currencyId" = OLD.id)
    OR EXISTS (SELECT 1 FROM public.ledger WHERE "functionalCurrencyId" = OLD.id)
    OR EXISTS (SELECT 1 FROM public.exchange_rate WHERE "baseCurrencyId" = OLD.id OR "quoteCurrencyId" = OLD.id)
  ) THEN
    RAISE EXCEPTION 'currency % scale is immutable once referenced', OLD.code USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  RETURN NEW;
END
$fn$`,
    ],
    ['drop any previous trigger', 'DROP TRIGGER IF EXISTS currency_guard ON public.currency'],
    ['create the guard', 'CREATE TRIGGER currency_guard BEFORE UPDATE OR DELETE ON public.currency FOR EACH ROW EXECUTE FUNCTION public.ledger_guard_currency()'],
  ]),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'audit_log',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('after', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('before', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('entityId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('entityType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('prevHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('seq', 'numeric', { notNull: true, codecRef: { codecId: 'pg/unboundedint@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'audit_log_hash_format_ea3e9dc1',
            sql`"prevHash" ~ '^[0-9a-f]{64}$' AND "hash" ~ '^[0-9a-f]{64}$'`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'balance_assertion',
        columns: [
          col('accountId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('asOf', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('evidenceRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('nativeAmount', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'import_record',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('exportCode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('fileHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('importedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('resultingLedgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'journal_entry',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdTxid', 'xid8', {
            notNull: true,
            default: fn(sql`pg_current_xact_id()`),
            codecRef: { codecId: 'sql/raw@1', typeParams: { sql: 'xid8' } },
          }),
          col('effectiveAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('operationId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reversesEntryId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('seq', 'numeric', { notNull: true, codecRef: { codecId: 'pg/unboundedint@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'journal_entry_kind_check_8840998e',
            sql`"kind" IN ('POSTING', 'REVERSAL')`,
          ),
          checkExpression('journal_entry_seq_positive_275e0eeb', sql`"seq" > 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'lot',
        columns: [
          col('accountId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('acquiredAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('costRemainingFunctional', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('currencyId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qtyInitial', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('qtyRemaining', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('sourcePostingId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('unitCostFunctional', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('voided', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'lot_consumption',
        columns: [
          col('costFunctional', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lotId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('postingId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('qty', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('lot_consumption_qty_positive_2e7c84e6', sql`"qty" > 0`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'operation',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('effectiveAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('effectiveDate', 'date', {
            notNull: true,
            codecRef: { codecId: 'pg/date-string@1' },
          }),
          col('evidenceRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('externalRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('idempotencyKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('originalCreatedBy', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('originalRecordedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('recordedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('reversesOperationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('ruleVersion', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('supersedesOperationId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('operation_type_present_a77613ea', sql`btrim("type") <> ''`),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'posting',
        columns: [
          col('accountId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('amount', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('createdBy', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('currencyId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('entryId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('functionalAmount', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('ledgerId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rate', 'numeric(38,18)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 38, scale: 18 } },
          }),
          col('rateEffectiveAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('rateId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
          col('rateOrigin', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('rateSource', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'posting_rateOrigin_check_61f1fd1a',
            sql`"rateOrigin" IN ('TABLE', 'USER_OVERRIDE', 'DERIVED')`,
          ),
          checkExpression('posting_rate_positive_c2c4c0b8', sql`"rate" > 0`),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'audit_log',
        constraint: 'audit_log_ledgerId_seq_key',
        columns: ['ledgerId', 'seq'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'journal_entry',
        constraint: 'journal_entry_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'journal_entry',
        constraint: 'journal_entry_ledgerId_seq_key',
        columns: ['ledgerId', 'seq'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'lot',
        constraint: 'lot_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'lot_consumption',
        constraint: 'lot_consumption_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'operation',
        constraint: 'operation_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'operation',
        constraint: 'operation_ledgerId_idempotencyKey_key',
        columns: ['ledgerId', 'idempotencyKey'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_ledgerId_id_key',
        columns: ['ledgerId', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_log',
        index: 'audit_log_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'balance_assertion',
        index: 'balance_assertion_ledgerId_accountId_asOf_idx_267f7360',
        columns: ['ledgerId', 'accountId', 'asOf'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'balance_assertion',
        index: 'balance_assertion_ledgerId_accountId_idx_bed6d810',
        columns: ['ledgerId', 'accountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'balance_assertion',
        index: 'balance_assertion_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'import_record',
        index: 'import_record_resultingLedgerId_idx_a91c04cf',
        columns: ['resultingLedgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'journal_entry',
        index: 'journal_entry_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'journal_entry',
        index: 'journal_entry_ledgerId_operationId_idx_78d5843a',
        columns: ['ledgerId', 'operationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'journal_entry',
        index: 'journal_entry_ledgerId_reversesEntryId_idx_f4360596',
        columns: ['ledgerId', 'reversesEntryId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot',
        index: 'lot_currencyId_idx_807c74e9',
        columns: ['currencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot',
        index: 'lot_ledgerId_accountId_currencyId_acquiredAt_idx_f8f87f52',
        columns: ['ledgerId', 'accountId', 'currencyId', 'acquiredAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot',
        index: 'lot_ledgerId_accountId_idx_bed6d810',
        columns: ['ledgerId', 'accountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot',
        index: 'lot_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot',
        index: 'lot_ledgerId_sourcePostingId_idx_f6ccfc34',
        columns: ['ledgerId', 'sourcePostingId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot_consumption',
        index: 'lot_consumption_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot_consumption',
        index: 'lot_consumption_ledgerId_lotId_idx_047fa335',
        columns: ['ledgerId', 'lotId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'lot_consumption',
        index: 'lot_consumption_ledgerId_postingId_idx_739b19e0',
        columns: ['ledgerId', 'postingId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'operation',
        index: 'operation_external_ref_key_f06e5de9',
        columns: ['ledgerId', 'externalRef'],
        extras: { where: sql`"externalRef" IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'operation',
        index: 'operation_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'operation',
        index: 'operation_ledgerId_reversesOperationId_idx_c3a0bd76',
        columns: ['ledgerId', 'reversesOperationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'operation',
        index: 'operation_ledgerId_supersedesOperationId_idx_78253e76',
        columns: ['ledgerId', 'supersedesOperationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'operation',
        index: 'operation_reverses_key_57f19c92',
        columns: ['reversesOperationId'],
        extras: { where: sql`"reversesOperationId" IS NOT NULL`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_currencyId_idx_807c74e9',
        columns: ['currencyId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_ledgerId_accountId_idx_bed6d810',
        columns: ['ledgerId', 'accountId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_ledgerId_entryId_idx_8f58b014',
        columns: ['ledgerId', 'entryId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_ledgerId_idx_71c79e76',
        columns: ['ledgerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_ledgerId_rateId_idx_ad535992',
        columns: ['ledgerId', 'rateId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'audit_log',
        foreignKey: {
          name: 'audit_log_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'balance_assertion',
        foreignKey: {
          name: 'balance_assertion_ledgerId_accountId_fkey',
          columns: ['ledgerId', 'accountId'],
          references: { schema: 'public', table: 'account', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'balance_assertion',
        foreignKey: {
          name: 'balance_assertion_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'import_record',
        foreignKey: {
          name: 'import_record_resultingLedgerId_fkey',
          columns: ['resultingLedgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'journal_entry',
        foreignKey: {
          name: 'journal_entry_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'journal_entry',
        foreignKey: {
          name: 'journal_entry_ledgerId_operationId_fkey',
          columns: ['ledgerId', 'operationId'],
          references: { schema: 'public', table: 'operation', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'journal_entry',
        foreignKey: {
          name: 'journal_entry_ledgerId_reversesEntryId_fkey',
          columns: ['ledgerId', 'reversesEntryId'],
          references: { schema: 'public', table: 'journal_entry', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot',
        foreignKey: {
          name: 'lot_currencyId_fkey',
          columns: ['currencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot',
        foreignKey: {
          name: 'lot_ledgerId_accountId_fkey',
          columns: ['ledgerId', 'accountId'],
          references: { schema: 'public', table: 'account', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot',
        foreignKey: {
          name: 'lot_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot',
        foreignKey: {
          name: 'lot_ledgerId_sourcePostingId_fkey',
          columns: ['ledgerId', 'sourcePostingId'],
          references: { schema: 'public', table: 'posting', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot_consumption',
        foreignKey: {
          name: 'lot_consumption_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot_consumption',
        foreignKey: {
          name: 'lot_consumption_ledgerId_lotId_fkey',
          columns: ['ledgerId', 'lotId'],
          references: { schema: 'public', table: 'lot', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'lot_consumption',
        foreignKey: {
          name: 'lot_consumption_ledgerId_postingId_fkey',
          columns: ['ledgerId', 'postingId'],
          references: { schema: 'public', table: 'posting', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'operation',
        foreignKey: {
          name: 'operation_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'operation',
        foreignKey: {
          name: 'operation_ledgerId_reversesOperationId_fkey',
          columns: ['ledgerId', 'reversesOperationId'],
          references: { schema: 'public', table: 'operation', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'operation',
        foreignKey: {
          name: 'operation_ledgerId_supersedesOperationId_fkey',
          columns: ['ledgerId', 'supersedesOperationId'],
          references: { schema: 'public', table: 'operation', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'posting',
        foreignKey: {
          name: 'posting_currencyId_fkey',
          columns: ['currencyId'],
          references: { schema: 'public', table: 'currency', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'posting',
        foreignKey: {
          name: 'posting_ledgerId_accountId_fkey',
          columns: ['ledgerId', 'accountId'],
          references: { schema: 'public', table: 'account', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'posting',
        foreignKey: {
          name: 'posting_ledgerId_entryId_fkey',
          columns: ['ledgerId', 'entryId'],
          references: { schema: 'public', table: 'journal_entry', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'posting',
        foreignKey: {
          name: 'posting_ledgerId_fkey',
          columns: ['ledgerId'],
          references: { schema: 'public', table: 'ledger', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'posting',
        foreignKey: {
          name: 'posting_ledgerId_rateId_fkey',
          columns: ['ledgerId', 'rateId'],
          references: { schema: 'public', table: 'exchange_rate', columns: ['ledgerId', 'id'] },
          onDelete: 'restrict',
        },
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
