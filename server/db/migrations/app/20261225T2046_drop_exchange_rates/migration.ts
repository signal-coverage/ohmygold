#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2d1c1e1f22d5ba544a5cd570e1acb3dcbcee679f30ea08587147874f50923783/contract';
import startContract from '../../snapshots/2d1c1e1f22d5ba544a5cd570e1acb3dcbcee679f30ea08587147874f50923783/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/adeddea0cc693e04a2e0b75687ba37ac36af043be9d80cee408c33c111265940/contract';
import endContract from '../../snapshots/adeddea0cc693e04a2e0b75687ba37ac36af043be9d80cee408c33c111265940/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql). Exchange rates and converted values leave the books: the currency guard no longer
// reads public.exchange_rate (its triggers go with the table). CREATE OR REPLACE drops a function's settings; this one
// had none, and now declares SECURITY DEFINER and search_path, so row-level security cannot hide from it the rows that
// freeze a scale. The currency_guard trigger stays.
const guardCurrency = rawSql({
  id: 'function.ledger_guard_currency.no_exchange_rate',
  label: 'Guard the currency catalog without exchange rates',
  operationClass: 'additive',
  target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: 'currency' } },
  precheck: [],
  execute: [
    {
      description: 'create or replace the currency guard',
      sql: `CREATE OR REPLACE FUNCTION public.ledger_guard_currency() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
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
  ) THEN
    RAISE EXCEPTION 'currency % scale is immutable once referenced', OLD.code USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  RETURN NEW;
END
$fn$`,
    },
  ],
  postcheck: [],
});

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_ledgerId_rateId_fkey',
        kind: 'foreignKey',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'posting',
        constraint: 'posting_rateOrigin_check_61f1fd1a',
      }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'functionalAmount' }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'rate' }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'rateEffectiveAt' }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'rateOrigin' }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'rateSource' }),
      this.dropTable({ schema: 'public', table: 'exchange_rate' }),
      this.dropIndex({
        schema: 'public',
        table: 'posting',
        index: 'posting_ledgerId_rateId_idx_ad535992',
      }),
      this.dropColumn({ schema: 'public', table: 'posting', column: 'rateId' }),
      guardCurrency,
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
