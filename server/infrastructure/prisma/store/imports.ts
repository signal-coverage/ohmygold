import type { ImportRecord, LedgerTx } from "@/server/application/ports";
import type { DbTx } from "@/server/infrastructure/prisma/types";

export function createImports(tx: DbTx): LedgerTx["imports"] {
  return {
    // Row level security refuses a record for another ledger than the scope's.
    async add(record) {
      await tx.orm.public.ImportRecord.create({ ...record });
    },

    // Not filtered by ledger on purpose: the policies show the scope's records and those of the actor's own ledgers.
    async byFileHash(fileHash): Promise<ImportRecord[]> {
      const rows = await tx.orm.public.ImportRecord.where({ fileHash }).all();
      return rows
        .map(({ id, exportCode, importedAt, resultingLedgerId, createdBy }) => ({ id, exportCode, fileHash, importedAt, resultingLedgerId, createdBy }))
        .sort((a, b) => a.importedAt.getTime() - b.importedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },
  };
}
