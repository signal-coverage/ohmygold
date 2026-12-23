#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/22fa6a9d4dec1c7936446c849c97d6cbb2ebdebb4f82b6c6852a3ddd08b9264b/contract';
import endContract from '../../snapshots/22fa6a9d4dec1c7936446c849c97d6cbb2ebdebb4f82b6c6852a3ddd08b9264b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/3b5f0af803236e0b83759621dd2f177601be1839f9c12f9e4716f06318bbf32a/contract';
import startContract from '../../snapshots/3b5f0af803236e0b83759621dd2f177601be1839f9c12f9e4716f06318bbf32a/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

// HARDENING (hand-authored rawSql). The books have no timezone: effectiveAt is the wall-clock time the user typed, stored
// as if UTC, so its date is read straight off it. Replaces the two functions that read the dropped column.
const replaceFunction = (id: string, label: string, table: string, sql: string) =>
  rawSql({
    id,
    label,
    operationClass: 'additive',
    target: { id: 'postgres', details: { schema: 'public', objectType: 'table', name: table } },
    precheck: [],
    execute: [{ description: label, sql }],
    postcheck: [],
  });

const hardening = [
  replaceFunction('function.ledger_stamp_operation.no_timezone', 'Date operations without a timezone', 'operation', `CREATE OR REPLACE FUNCTION public.ledger_stamp_operation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF NEW."effectiveDate" <> (NEW."effectiveAt" AT TIME ZONE 'UTC')::date THEN
    RAISE EXCEPTION 'effectiveDate % is not the date of %', NEW."effectiveDate", NEW."effectiveAt"
      USING ERRCODE = 'check_violation', TABLE = 'operation';
  END IF;
  NEW."recordedAt" := now();
  RETURN NEW;
END
$fn$`),
  replaceFunction('function.ledger_guard_ledger.no_timezone', 'Guard the ledger without a timezone', 'ledger', `CREATE OR REPLACE FUNCTION public.ledger_guard_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."lastSeq" <> 0 THEN
    RAISE EXCEPTION 'a new ledger starts with lastSeq 0' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."functionalCurrencyId" IS DISTINCT FROM OLD."functionalCurrencyId" THEN
    RAISE EXCEPTION 'ledger functional currency is immutable' USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."lastSeq" NOT IN (OLD."lastSeq", OLD."lastSeq" + 1) THEN
    RAISE EXCEPTION 'ledger.lastSeq moves forward by one at a time (% -> %)', OLD."lastSeq", NEW."lastSeq" USING ERRCODE = 'check_violation', TABLE = 'ledger';
  END IF;
  RETURN NEW;
END
$fn$`),
];

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [this.dropColumn({ schema: 'public', table: 'ledger', column: 'timezone' }), ...hardening];
  }
}

MigrationCLI.run(import.meta.url, M);
