import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx, StoredConsumption } from "@/server/application/ports";
import type { Lot, LotTake } from "@/server/domain";
import { fromDbDecimal, toDbDecimal } from "@/server/infrastructure/prisma/mappers";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

const text = "pg/text@1" as const;

/** The instants of `lastActivity` leave Postgres as ISO text: `to_char` keeps the millisecond the domain works in. */
const ISO_UTC = `YYYY-MM-DD"T"HH24:MI:SS.MS"Z"`;

export function createLots(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["lots"] {
  const { ledgerId, actor, clock, ids } = env;

  const consumptionRows = async (entryId?: string) =>
    entryId === undefined
      ? tx.query(
          tx.raw.sql`
            SELECT c."lotId"::text AS lot, c."postingId"::text AS posting, c.qty::text AS qty, c."costFunctional"::text AS cost
            FROM lot_consumption c
            JOIN posting p ON p.id = c."postingId" AND p."ledgerId" = c."ledgerId"
            JOIN journal_entry e ON e.id = p."entryId" AND e."ledgerId" = p."ledgerId"
            JOIN lot l ON l.id = c."lotId" AND l."ledgerId" = c."ledgerId"
            WHERE c."ledgerId" = ${ledgerId}
            ORDER BY e.seq, p.position, l."acquiredAt", l.id`
            .returnsRow({ lot: text, posting: text, qty: text, cost: text })
            .build(),
        )
      : tx.query(
          tx.raw.sql`
            SELECT c."lotId"::text AS lot, c."postingId"::text AS posting, c.qty::text AS qty, c."costFunctional"::text AS cost
            FROM lot_consumption c
            JOIN posting p ON p.id = c."postingId" AND p."ledgerId" = c."ledgerId"
            JOIN lot l ON l.id = c."lotId" AND l."ledgerId" = c."ledgerId"
            WHERE c."ledgerId" = ${ledgerId} AND p."entryId" = ${entryId}
            ORDER BY p.position, l."acquiredAt", l.id`
            .returnsRow({ lot: text, posting: text, qty: text, cost: text })
            .build(),
        );

  return {
    async all() {
      const rows = await tx.orm.public.Lot.where({ ledgerId }).orderBy((l) => l.acquiredAt.asc()).all();
      const catalog = await currencies.byId();
      return rows
        .map((row): Lot => {
          const currency = catalog.get(row.currencyId);
          if (!currency) throw new StoreInvariantError(`lot ${row.id} has an unknown currency`);
          return {
            id: row.id,
            accountId: row.accountId,
            currency: currency.code,
            acquiredAt: row.acquiredAt,
            heldSince: row.heldSince,
            qtyInitial: fromDbDecimal(row.qtyInitial),
            qtyRemaining: fromDbDecimal(row.qtyRemaining),
            unitCostFunctional: fromDbDecimal(row.unitCostFunctional),
            costRemainingFunctional: fromDbDecimal(row.costRemainingFunctional),
            sourcePostingRef: row.sourcePostingId,
            voided: row.voided,
          };
        })
        .sort((a, b) => a.acquiredAt.getTime() - b.acquiredAt.getTime() || a.id.localeCompare(b.id));
    },

    async insert(lot, sourcePostingId) {
      await tx.orm.public.Lot.create({
        id: lot.id,
        ledgerId,
        accountId: lot.accountId,
        currencyId: await currencies.repo.idOf(lot.currency),
        acquiredAt: lot.acquiredAt,
        heldSince: lot.heldSince,
        qtyInitial: toDbDecimal(lot.qtyInitial),
        qtyRemaining: toDbDecimal(lot.qtyRemaining),
        unitCostFunctional: toDbDecimal(lot.unitCostFunctional),
        costRemainingFunctional: toDbDecimal(lot.costRemainingFunctional),
        sourcePostingId,
        voided: lot.voided,
        createdAt: clock.now(),
        createdBy: actor.userId,
      });
    },

    async apply(after) {
      for (const lot of after) {
        const updated = await tx.orm.public.Lot.where({ ledgerId, id: lot.id }).updateFirst({
          qtyRemaining: toDbDecimal(lot.qtyRemaining),
          costRemainingFunctional: toDbDecimal(lot.costRemainingFunctional),
          voided: lot.voided,
        });
        if (!updated) throw new StoreInvariantError(`lot ${lot.id} does not exist`);
      }
    },

    async addConsumption(c) {
      await tx.orm.public.LotConsumption.create({
        id: ids.newId(),
        ledgerId,
        lotId: c.lotId,
        postingId: c.postingId,
        qty: toDbDecimal(c.qty),
        costFunctional: toDbDecimal(c.costFunctional),
        createdAt: clock.now(),
        createdBy: actor.userId,
      });
    },

    async consumptionsFor(entryId): Promise<LotTake[]> {
      return (await consumptionRows(entryId)).map((r) => ({ lotId: r.lot, qty: fromDbDecimal(r.qty), costFunctional: fromDbDecimal(r.cost) }));
    },

    async allConsumptions(): Promise<StoredConsumption[]> {
      return (await consumptionRows()).map((r) => ({ lotId: r.lot, postingId: r.posting, qty: fromDbDecimal(r.qty), costFunctional: fromDbDecimal(r.cost) }));
    },

    async createdBy(entryId) {
      const rows = await tx.query(
        tx.raw.sql`
          SELECT l.id::text AS v
          FROM lot l
          JOIN posting p ON p.id = l."sourcePostingId" AND p."ledgerId" = l."ledgerId"
          WHERE l."ledgerId" = ${ledgerId} AND p."entryId" = ${entryId}
          ORDER BY p.position, l.id`
          .returnsRow({ v: text })
          .build(),
      );
      return rows.map((r) => r.v);
    },

    async lastActivity(accountId, currency, opts) {
      const ignored = opts?.ignoreReversalOf ?? "";
      const currencyId = (await currencies.idsByCode()).get(currency);
      if (currencyId === undefined) return null;
      const rows = await tx.query(
        tx.raw.sql`
          SELECT coalesce(to_char(max(x.at) AT TIME ZONE 'UTC', ${ISO_UTC}::text), '') AS v
          FROM (
            SELECT e."effectiveAt" AS at
            FROM lot l
            JOIN posting p ON p.id = l."sourcePostingId" AND p."ledgerId" = l."ledgerId"
            JOIN journal_entry e ON e.id = p."entryId" AND e."ledgerId" = p."ledgerId"
            WHERE l."ledgerId" = ${ledgerId} AND l."accountId" = ${accountId} AND l."currencyId" = ${currencyId} AND NOT l.voided
            UNION ALL
            SELECT coalesce(r."effectiveAt", e."effectiveAt") AS at
            FROM lot_consumption c
            JOIN lot l ON l.id = c."lotId" AND l."ledgerId" = c."ledgerId"
            JOIN posting p ON p.id = c."postingId" AND p."ledgerId" = c."ledgerId"
            JOIN journal_entry e ON e.id = p."entryId" AND e."ledgerId" = p."ledgerId"
            LEFT JOIN journal_entry r ON r."ledgerId" = e."ledgerId" AND r."reversesEntryId" = e.id
            WHERE c."ledgerId" = ${ledgerId} AND l."accountId" = ${accountId} AND l."currencyId" = ${currencyId} AND NOT l.voided
              AND e.id::text <> ${ignored}
          ) x`
          .returnsRow({ v: text })
          .build(),
      );
      const iso = rows[0]?.v;
      return iso === undefined || iso === "" ? null : new Date(iso);
    },
  };
}
