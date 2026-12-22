import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { PostedEntry, PostedPosting } from "@/server/domain";
import { fromDbDecimal, fromSeq, toDbDecimal, toSeq } from "@/server/infrastructure/prisma/mappers";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createEntries(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["entries"] {
  const { ledgerId, actor, clock } = env;

  const toPosting = async (row: {
    id: string;
    accountId: string;
    currencyId: string;
    amount: string;
    functionalAmount: string;
    rate: string;
    rateSource: string;
    rateId: string | null;
    rateEffectiveAt: Date;
    rateOrigin: PostedPosting["rate"]["origin"];
  }): Promise<PostedPosting> => {
    const currency = (await currencies.byId()).get(row.currencyId);
    if (!currency) throw new StoreInvariantError(`posting ${row.id} has an unknown currency`);
    return {
      id: row.id,
      accountId: row.accountId,
      currency,
      amount: fromDbDecimal(row.amount),
      functionalAmount: fromDbDecimal(row.functionalAmount),
      rate: {
        rate: fromDbDecimal(row.rate),
        source: row.rateSource,
        effectiveAt: row.rateEffectiveAt,
        origin: row.rateOrigin,
        ...(row.rateId !== null && { rateId: row.rateId }),
      },
    };
  };

  const toEntry = async (
    row: { id: string; operationId: string; seq: bigint; effectiveAt: Date; kind: PostedEntry["kind"]; reversesEntryId: string | null },
    postings: readonly Parameters<typeof toPosting>[0][],
  ): Promise<PostedEntry> => ({
    id: row.id,
    ledgerId,
    operationId: row.operationId,
    seq: toSeq(row.seq),
    effectiveAt: row.effectiveAt,
    kind: row.kind,
    postings: await Promise.all(postings.map(toPosting)),
    ...(row.reversesEntryId !== null && { reversesEntryId: row.reversesEntryId }),
  });

  return {
    async insert(entry) {
      const catalog = await currencies.idsByCode();
      const now = clock.now();
      await tx.orm.public.JournalEntry.create({
        id: entry.id,
        ledgerId,
        operationId: entry.operationId,
        effectiveAt: entry.effectiveAt,
        kind: entry.kind,
        seq: fromSeq(entry.seq),
        createdAt: now,
        createdBy: actor.userId,
        ...(entry.reversesEntryId !== undefined && { reversesEntryId: entry.reversesEntryId }),
      });
      for (const [position, p] of entry.postings.entries()) {
        const currencyId = catalog.get(p.currency.code);
        if (currencyId === undefined) throw new StoreInvariantError(`unknown currency ${p.currency.code}`);
        await tx.orm.public.Posting.create({
          id: p.id,
          ledgerId,
          entryId: entry.id,
          accountId: p.accountId,
          currencyId,
          amount: toDbDecimal(p.amount),
          functionalAmount: toDbDecimal(p.functionalAmount),
          rate: toDbDecimal(p.rate.rate),
          rateSource: p.rate.source,
          rateEffectiveAt: p.rate.effectiveAt,
          rateOrigin: p.rate.origin,
          position,
          createdAt: now,
          createdBy: actor.userId,
          ...(p.rate.rateId !== undefined && { rateId: p.rate.rateId }),
        });
      }
    },

    async forOperation(operationId) {
      const row = await tx.orm.public.JournalEntry.where({ ledgerId, operationId }).orderBy((e) => e.seq.asc()).first();
      if (!row) return null;
      const postings = await tx.orm.public.Posting.where({ ledgerId, entryId: row.id }).orderBy((p) => p.position.asc()).all();
      return toEntry(row, postings);
    },

    async all() {
      const rows = await tx.orm.public.JournalEntry.where({ ledgerId }).orderBy((e) => e.seq.asc()).all();
      const postings = await tx.orm.public.Posting.where({ ledgerId }).orderBy((p) => p.position.asc()).all();
      const byEntry = new Map<string, typeof postings>();
      for (const p of postings) byEntry.set(p.entryId, [...(byEntry.get(p.entryId) ?? []), p]);
      return Promise.all(rows.map((row) => toEntry(row, byEntry.get(row.id) ?? [])));
    },
  };
}
