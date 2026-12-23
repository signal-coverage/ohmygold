import type { ImportRecord, LedgerTx } from "@/server/application/ports";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

/** Drops columns the application does not use and orders by date, oldest first. */
function toRecords(rows: readonly ImportRecord[]): ImportRecord[] {
  return rows
    .map(({ id, exportCode, fileHash, importedAt, resultingLedgerId, createdBy }) => ({ id, exportCode, fileHash, importedAt, resultingLedgerId, createdBy }))
    .sort((a, b) => a.importedAt.getTime() - b.importedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function createImports(tx: DbTx, env: StoreEnv): LedgerTx["imports"] {
  return {
    // Row level security refuses a record for another ledger than the scope's.
    async add(record) {
      await tx.orm.public.ImportRecord.create({ ...record });
    },

    // The policies also show the records of the actor's other ledgers, so the scope is a filter here.
    async list() {
      return toRecords(await tx.orm.public.ImportRecord.where({ resultingLedgerId: env.ledgerId }).all());
    },

    // Not filtered by ledger on purpose: the policies show the scope's records and those of the actor's own ledgers.
    async byFileHash(fileHash) {
      return toRecords(await tx.orm.public.ImportRecord.where({ fileHash }).all());
    },
  };
}
