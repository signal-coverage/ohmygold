import { nextAuditRecord } from "@/server/application/audit";
import type { AuditRecord, LedgerTx } from "@/server/application/ports";
import { fromSeq, toSeq } from "@/server/infrastructure/prisma/mappers";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createAudit(tx: DbTx, env: StoreEnv): LedgerTx["audit"] {
  const { ledgerId, clock, ids } = env;

  const toRecord = (row: {
    seq: bigint;
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    at: Date;
    before: unknown;
    after: unknown;
    prevHash: string;
    hash: string;
  }): AuditRecord => ({
    seq: toSeq(row.seq),
    actorId: row.actorId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    at: row.at,
    before: row.before ?? null,
    after: row.after ?? null,
    prevHash: row.prevHash,
    hash: row.hash,
  });

  const head = async (): Promise<AuditRecord | null> => {
    const row = await tx.orm.public.AuditLog.where({ ledgerId }).orderBy((a) => a.seq.desc()).first();
    return row ? toRecord(row) : null;
  };

  return {
    head,

    async all() {
      const rows = await tx.orm.public.AuditLog.where({ ledgerId }).orderBy((a) => a.seq.asc()).all();
      return rows.map(toRecord);
    },

    // The head is read under the ledger lock of the write run, so two appends never chain to the same parent.
    async append(append) {
      const record = nextAuditRecord(ledgerId, await head(), append, clock.now());
      await tx.orm.public.AuditLog.create({
        id: ids.newId(),
        ledgerId,
        actorId: record.actorId,
        action: record.action,
        entityType: record.entityType,
        entityId: record.entityId,
        at: record.at,
        before: record.before as never,
        after: record.after as never,
        seq: fromSeq(record.seq),
        prevHash: record.prevHash,
        hash: record.hash,
      });
      return record;
    },
  };
}
