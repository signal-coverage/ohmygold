import type { LedgerTx } from "@/server/application/ports";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createMembers(tx: DbTx, env: StoreEnv): LedgerTx["members"] {
  const { ledgerId, actor, ids } = env;
  return {
    async get(userId) {
      const row = await tx.orm.public.LedgerMember.where({ ledgerId, userId }).first();
      return row ? { role: row.role } : null;
    },
    async add(userId, role) {
      await tx.orm.public.LedgerMember.create({ id: ids.newId(), ledgerId, userId, role, createdBy: actor.userId });
    },
    async list() {
      const rows = await tx.orm.public.LedgerMember.where({ ledgerId }).all();
      const members = rows.map((r) => ({ userId: r.userId, role: r.role }));
      return members.sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
    },
  };
}
