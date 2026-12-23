import { IdempotencyConflictError, StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { ExchangeRate } from "@/server/domain";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { fromDbDecimal, toDbDecimal } from "@/server/infrastructure/prisma/mappers";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import { findSqlError } from "@/server/infrastructure/prisma/errors";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createRates(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["rates"] {
  const { ledgerId, actor, clock } = env;

  const toRate = async (row: {
    id: string;
    baseCurrencyId: string;
    quoteCurrencyId: string;
    rate: string;
    effectiveAt: Date;
    source: string;
    sourceType: ExchangeRate["sourceType"];
    supersedesId: string | null;
    createdAt: Date;
  }): Promise<ExchangeRate> => {
    const catalog = await currencies.byId();
    const base = catalog.get(row.baseCurrencyId);
    const quote = catalog.get(row.quoteCurrencyId);
    if (!base || !quote) throw new StoreInvariantError(`rate ${row.id} has an unknown currency`);
    return {
      id: row.id,
      base: base.code,
      quote: quote.code,
      rate: fromDbDecimal(row.rate),
      effectiveAt: row.effectiveAt,
      source: row.source,
      sourceType: row.sourceType,
      createdAt: row.createdAt,
      ...(row.supersedesId !== null && { supersedesId: row.supersedesId }),
    };
  };

  return {
    async candidates(base, quote, at) {
      const ids = await currencies.idsByCode();
      const baseId = ids.get(base);
      const quoteId = ids.get(quote);
      if (baseId === undefined || quoteId === undefined) return [];
      const rows = await tx.orm.public.ExchangeRate
        .where({ ledgerId })
        .where((r) =>
          and(
            or(and(r.baseCurrencyId.eq(baseId), r.quoteCurrencyId.eq(quoteId)), and(r.baseCurrencyId.eq(quoteId), r.quoteCurrencyId.eq(baseId))),
            r.effectiveAt.lte(at),
          ),
        )
        .all();
      return Promise.all(rows.map(toRate));
    },

    async all() {
      const rows = await tx.orm.public.ExchangeRate.where({ ledgerId }).orderBy((r) => r.effectiveAt.asc()).all();
      const rates = await Promise.all(rows.map(toRate));
      return rates.sort((a, b) => a.effectiveAt.getTime() - b.effectiveAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },

    async add(r) {
      const catalog = await currencies.idsByCode();
      const baseCurrencyId = catalog.get(r.base);
      const quoteCurrencyId = catalog.get(r.quote);
      if (baseCurrencyId === undefined || quoteCurrencyId === undefined) throw new StoreInvariantError(`unknown currency in ${r.base}/${r.quote}`);
      try {
        const row = await tx.orm.public.ExchangeRate.create({
          id: r.id,
          ledgerId,
          baseCurrencyId,
          quoteCurrencyId,
          rate: toDbDecimal(r.rate),
          effectiveAt: r.effectiveAt,
          source: r.source,
          sourceType: r.sourceType,
          createdAt: clock.now(),
          createdBy: actor.userId,
          ...(r.supersedesId !== undefined && { supersedesId: r.supersedesId }),
        });
        return toRate(row);
      } catch (error) {
        // The id is a primary key shared by every ledger: a hit means the client reused an id (R15).
        const sql = findSqlError(error);
        if (sql?.sqlState === "23505" && sql.constraint?.endsWith("_pkey")) throw new IdempotencyConflictError(r.id);
        throw error;
      }
    },
  };
}
