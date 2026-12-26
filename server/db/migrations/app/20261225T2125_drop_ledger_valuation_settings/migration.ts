#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/29a574ab04cd89f5d3cca631a8eecfd9e0d11cf03d3fd224a13b6e63604b2f81/contract';
import endContract from '../../snapshots/29a574ab04cd89f5d3cca631a8eecfd9e0d11cf03d3fd224a13b6e63604b2f81/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/adeddea0cc693e04a2e0b75687ba37ac36af043be9d80cee408c33c111265940/contract';
import startContract from '../../snapshots/adeddea0cc693e04a2e0b75687ba37ac36af043be9d80cee408c33c111265940/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql). The books have no currency of their own and no rate settings.
// - The two currency scope triggers on these columns are dropped BEFORE the columns: their UPDATE OF list depends on
//   them. ledger_currency_in_scope() stays for account and posting.
// - ledger_guard_ledger() loses the functional currency rule and keeps the lastSeq ones; ledger_guard_currency() no
//   longer reads public.ledger. CREATE OR REPLACE drops a function's settings, so both declare SECURITY DEFINER and
//   search_path as they had them. The ledger_guard and currency_guard triggers stay.
const hardening = (id: string, label: string, table: string, sql: string) =>
  rawSql({
    id,
    label,
    operationClass: 'widening',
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
      hardening(
        'trigger.ledger.ledger_currency_in_scope.drop',
        'Drop the currency scope trigger of ledger',
        'ledger',
        'DROP TRIGGER ledger_currency_in_scope ON public.ledger',
      ),
      hardening(
        'trigger.ledger_member.ledger_member_currency_in_scope.drop',
        'Drop the currency scope trigger of ledger_member',
        'ledger_member',
        'DROP TRIGGER ledger_member_currency_in_scope ON public.ledger_member',
      ),
      this.dropConstraint({
        schema: 'public',
        table: 'ledger',
        constraint: 'ledger_functionalCurrencyId_fkey',
        kind: 'foreignKey',
      }),
      this.dropConstraint({
        schema: 'public',
        table: 'ledger_member',
        constraint: 'ledger_member_displayCurrencyId_fkey',
        kind: 'foreignKey',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ledger',
        constraint: 'ledger_default_rate_source_present_c10ce0d7',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ledger',
        constraint: 'ledger_rate_max_age_positive_1bf3bed8',
      }),
      this.dropColumn({ schema: 'public', table: 'ledger', column: 'defaultRateSource' }),
      this.dropColumn({ schema: 'public', table: 'ledger', column: 'rateMaxAgeDays' }),
      this.dropIndex({
        schema: 'public',
        table: 'ledger',
        index: 'ledger_functionalCurrencyId_idx_e1701ecf',
      }),
      this.dropColumn({ schema: 'public', table: 'ledger', column: 'functionalCurrencyId' }),
      this.dropIndex({
        schema: 'public',
        table: 'ledger_member',
        index: 'ledger_member_displayCurrencyId_idx_561cc802',
      }),
      this.dropColumn({ schema: 'public', table: 'ledger_member', column: 'displayCurrencyId' }),
      hardening(
        'function.ledger_guard_ledger.no_functional_currency',
        'Guard the ledger without a functional currency',
        'ledger',
        `CREATE OR REPLACE FUNCTION public.ledger_guard_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."lastSeq" <> 0 THEN
    RAISE EXCEPTION 'a new ledger starts with lastSeq 0' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."lastSeq" NOT IN (OLD."lastSeq", OLD."lastSeq" + 1) THEN
    RAISE EXCEPTION 'ledger.lastSeq moves forward by one at a time (% -> %)', OLD."lastSeq", NEW."lastSeq" USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  RETURN NEW;
END
$fn$`,
      ),
      hardening(
        'function.ledger_guard_currency.no_ledger',
        'Guard the currency catalog without ledger currencies',
        'currency',
        `CREATE OR REPLACE FUNCTION public.ledger_guard_currency() RETURNS trigger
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
  ) THEN
    RAISE EXCEPTION 'currency % scale is immutable once referenced', OLD.code USING ERRCODE = 'check_violation', TABLE = 'currency';
  END IF;
  RETURN NEW;
END
$fn$`,
      ),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
