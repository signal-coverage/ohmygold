import { StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createMembers(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["members"] {
  const { ledgerId, actor, ids } = env;
  const codeOf = async (currencyId: string | null): Promise<string | undefined> => {
    if (currencyId === null) return undefined;
    const code = (await currencies.byId()).get(currencyId)?.code;
    if (code === undefined) throw new StoreInvariantError(`unknown display currency ${currencyId}`);
    return code;
  };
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
      const members = await Promise.all(
        rows.map(async (r) => {
          const displayCurrency = await codeOf(r.displayCurrencyId);
          return { userId: r.userId, role: r.role, ...(displayCurrency !== undefined && { displayCurrency }) };
        }),
      );
      return members.sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
    },
    async displayCurrency(userId) {
      const row = await tx.orm.public.LedgerMember.where({ ledgerId, userId }).first();
      return (await codeOf(row?.displayCurrencyId ?? null)) ?? null;
    },
    async setDisplayCurrency(userId, code) {
      const displayCurrencyId = code === null ? null : await currencies.repo.idOf(code);
      const updated = await tx.orm.public.LedgerMember.where({ ledgerId, userId }).updateFirst({ displayCurrencyId });
      if (!updated) throw new StoreInvariantError(`${userId} is not a member`);
    },
  };
}
