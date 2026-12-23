import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerRecord, LedgerTx } from "@/server/application/ports";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import { toSeq } from "@/server/infrastructure/prisma/mappers";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createLedgers(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["ledgers"] {
  const { ledgerId, actor } = env;

  return {
    async get() {
      const row = await tx.orm.public.Ledger.where({ id: ledgerId }).first();
      if (!row) return null;
      const functional = (await currencies.byId()).get(row.functionalCurrencyId);
      if (!functional) throw new StoreInvariantError(`ledger ${ledgerId} has an unknown functional currency`);
      const record: LedgerRecord = {
        id: row.id,
        name: row.name,
        functional,
        timezone: row.timezone,
        status: row.status,
        lastSeq: toSeq(row.lastSeq),
        defaultRateSource: row.defaultRateSource,
        rateMaxAgeDays: row.rateMaxAgeDays,
        ...(row.lockedThrough !== null && { lockedThrough: row.lockedThrough }),
        ...(row.sourceExportCode !== null && { sourceExportCode: row.sourceExportCode }),
      };
      return record;
    },

    async create(l) {
      if (l.id !== ledgerId) throw new StoreInvariantError(`the unit of work is scoped to ledger ${ledgerId}, not ${l.id}`);
      const functionalCurrencyId = await currencies.repo.idOf(l.functionalCurrency);
      await tx.orm.public.Ledger.create({
        id: l.id,
        name: l.name,
        functionalCurrencyId,
        timezone: l.timezone,
        createdBy: actor.userId,
        ...(l.sourceExportCode !== undefined && { sourceExportCode: l.sourceExportCode }),
      });
    },

    async bumpSeq() {
      const rows = await tx.query(
        tx.raw.sql`UPDATE ledger SET "lastSeq" = "lastSeq" + 1 WHERE id = ${ledgerId} RETURNING "lastSeq"::text AS v`.returnsRow({ v: "pg/text@1" }).build(),
      );
      const next = rows[0]?.v;
      if (next === undefined) throw new StoreInvariantError(`ledger ${ledgerId} does not exist`);
      return toSeq(BigInt(next));
    },

    async update(patch) {
      const updated = await tx.orm.public.Ledger.where({ id: ledgerId }).updateFirst({
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.lockedThrough !== undefined && { lockedThrough: patch.lockedThrough }),
        ...(patch.status !== undefined && { status: patch.status }),
        ...(patch.defaultRateSource !== undefined && { defaultRateSource: patch.defaultRateSource }),
        ...(patch.rateMaxAgeDays !== undefined && { rateMaxAgeDays: patch.rateMaxAgeDays }),
      });
      if (!updated) throw new StoreInvariantError(`ledger ${ledgerId} does not exist`);
    },
  };
}
