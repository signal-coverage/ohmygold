import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import { StoreInvariantError } from "@/server/application/errors";
import type { CategoryRecord, LedgerTx } from "@/server/application/ports";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createCategories(tx: DbTx, env: StoreEnv): LedgerTx["categories"] {
  const { ledgerId, actor } = env;

  // `icon` and `colour` are plain text in the database: the use cases only write keys of the consts.
  const toCategory = (row: { id: string; type: CategoryRecord["type"]; name: string; icon: string; colour: string; status: CategoryRecord["status"] }): CategoryRecord => ({
    id: row.id,
    type: row.type,
    name: row.name,
    icon: row.icon as CategoryIconKey,
    colour: row.colour as CategoryColourKey,
    status: row.status,
  });

  return {
    async all() {
      const rows = await tx.orm.public.Category.where({ ledgerId })
        .orderBy([(c) => c.createdAt.asc(), (c) => c.id.asc()])
        .all();
      return rows.map(toCategory);
    },

    async get(id) {
      const row = await tx.orm.public.Category.where({ ledgerId, id }).first();
      return row ? toCategory(row) : null;
    },

    async create({ id, type, name, icon, colour }) {
      await tx.orm.public.Category.create({ id, ledgerId, type, name, icon, colour, createdBy: actor.userId });
    },

    async update(id, patch) {
      const updated = await tx.orm.public.Category.where({ ledgerId, id }).updateFirst({
        ...(patch.name !== undefined && { name: patch.name }),
        ...(patch.icon !== undefined && { icon: patch.icon }),
        ...(patch.colour !== undefined && { colour: patch.colour }),
        ...(patch.status !== undefined && { status: patch.status }),
      });
      if (!updated) throw new StoreInvariantError(`category ${id} does not exist`);
    },

    async labels() {
      const rows = await tx.orm.public.MovementCategory.where({ ledgerId }).all();
      return new Map(rows.map((row) => [row.operationId, row.categoryId] as const));
    },

    async labelOf(operationId) {
      const row = await tx.orm.public.MovementCategory.where({ ledgerId, operationId }).first();
      return row?.categoryId ?? null;
    },

    // Select-then-write is safe: the run holds the ledger lock, so nobody else labels this operation meanwhile.
    async label(operationId, categoryId) {
      const existing = await tx.orm.public.MovementCategory.where({ ledgerId, operationId }).first();
      if (existing) {
        await tx.orm.public.MovementCategory.where({ ledgerId, operationId }).updateFirst({ categoryId });
        return;
      }
      await tx.orm.public.MovementCategory.create({ operationId, ledgerId, categoryId, createdBy: actor.userId });
    },
  };
}
