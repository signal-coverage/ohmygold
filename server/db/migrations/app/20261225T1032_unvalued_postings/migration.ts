#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/09ebc9caf8645130b3a8a6d107fdf68652a4713671a2119ff693b86a1a32d31d/contract';
import startContract from '../../snapshots/09ebc9caf8645130b3a8a6d107fdf68652a4713671a2119ff693b86a1a32d31d/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ce710144b319bdc73f74cd2fa9a5baa9db7d969011c1f666e5c1de71dc2cff7b/contract';
import endContract from '../../snapshots/ce710144b319bdc73f74cd2fa9a5baa9db7d969011c1f666e5c1de71dc2cff7b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql). Postings no longer carry a valuation the database checks: the validator keeps sealing,
// the account currency match (R3) and the currency's amount scale (R7), and no longer reads the ledger. CREATE OR REPLACE
// drops a function's settings, so SECURITY DEFINER and search_path are declared again. The posting_validate trigger stays.
const hardening = [
  rawSql({
    id: 'function.ledger_validate_posting.unvalued',
    label: 'Validate postings without a valuation',
    operationClass: 'additive',
    target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: 'posting' } },
    precheck: [],
    execute: [
      {
        description: 'create or replace the posting validator',
        sql: `CREATE OR REPLACE FUNCTION public.ledger_validate_posting() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  entry_txid xid8;
  account_kind text;
  account_currency uuid;
  currency_scale integer;
  currency_code text;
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

  IF round(NEW.amount, currency_scale) <> NEW.amount THEN
    RAISE EXCEPTION 'amount % has more than % decimals for currency %', NEW.amount, currency_scale, currency_code
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  RETURN NEW;
END
$fn$`,
      },
    ],
    postcheck: [],
  }),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_rate_positive_c2c4c0b8',
      }),
      ...hardening,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
