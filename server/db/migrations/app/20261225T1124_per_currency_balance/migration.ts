#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2d1c1e1f22d5ba544a5cd570e1acb3dcbcee679f30ea08587147874f50923783/contract';
import endContract from '../../snapshots/2d1c1e1f22d5ba544a5cd570e1acb3dcbcee679f30ea08587147874f50923783/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ce710144b319bdc73f74cd2fa9a5baa9db7d969011c1f666e5c1de71dc2cff7b/contract';
import startContract from '../../snapshots/ce710144b319bdc73f74cd2fa9a5baa9db7d969011c1f666e5c1de71dc2cff7b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql). Cost lots leave the books: the currency guard no longer reads public.lot, the lot
// functions go (their triggers went with the tables), and an entry must now net to zero in each currency separately
// instead of in functional amounts. CREATE OR REPLACE drops a function's settings, so the balance check declares
// SECURITY DEFINER and search_path again. The posting_entry_balanced and currency_guard triggers stay.
const hardening = (id: string, label: string, table: string, operationClass: 'additive' | 'widening', sql: string) =>
  rawSql({
    id,
    label,
    operationClass,
    target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: table } },
    precheck: [],
    execute: [{ description: label, sql }],
    postcheck: [],
  });

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropTable({ schema: 'public', table: 'lot_consumption' }),
      this.dropTable({ schema: 'public', table: 'lot' }),
      hardening(
        'function.ledger_guard_currency.no_lot',
        'Guard the currency catalog without lots',
        'currency',
        'additive',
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
    OR EXISTS (SELECT 1 FROM public.ledger WHERE "functionalCurrencyId" = OLD.id)
    OR EXISTS (SELECT 1 FROM public.exchange_rate WHERE "baseCurrencyId" = OLD.id OR "quoteCurrencyId" = OLD.id)
  ) THEN
    RAISE EXCEPTION 'currency % scale is immutable once referenced', OLD.code USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  RETURN NEW;
END
$fn$`,
      ),
      hardening(
        'function.ledger_lot.drop',
        'Drop the lot functions',
        'lot',
        'widening',
        'DROP FUNCTION IF EXISTS public.ledger_guard_lot(), public.ledger_validate_lot()',
      ),
      hardening(
        'function.ledger_check_entry_balanced.per_currency',
        'Balance entries in each currency',
        'posting',
        'additive',
        `CREATE OR REPLACE FUNCTION public.ledger_check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
DECLARE
  off_currency uuid;
  off_total numeric;
BEGIN
  SELECT p."currencyId", SUM(p.amount) INTO off_currency, off_total
    FROM public.posting p WHERE p."entryId" = NEW."entryId"
    GROUP BY p."currencyId" HAVING SUM(p.amount) <> 0 LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'journal entry % is unbalanced: amounts in currency % sum to %', NEW."entryId", off_currency, off_total
      USING ERRCODE = 'check_violation', TABLE = 'posting';
  END IF;
  RETURN NULL;
END
$fn$`,
      ),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
