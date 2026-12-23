import { IdempotencyConflictError, StoreInvariantError } from "@/server/application/errors";
import type { LedgerTx } from "@/server/application/ports";
import type { Account } from "@/server/domain";
import type { CurrencyCatalog } from "@/server/infrastructure/prisma/store/currencies";
import { findSqlError } from "@/server/infrastructure/prisma/errors";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createAccounts(tx: DbTx, env: StoreEnv, currencies: CurrencyCatalog): LedgerTx["accounts"] {
  const { ledgerId, actor } = env;

  const toAccount = async (row: { id: string; ledgerId: string; kind: Account["kind"]; name: string; currencyId: string | null; status: Account["status"]; openedAt: string; isSystem: boolean }): Promise<Account> => {
    const code = row.currencyId === null ? undefined : (await currencies.byId()).get(row.currencyId)?.code;
    if (row.currencyId !== null && code === undefined) throw new StoreInvariantError(`account ${row.id} has an unknown currency`);
    return {
      id: row.id,
      ledgerId: row.ledgerId,
      kind: row.kind,
      name: row.name,
      ...(code !== undefined && { currency: code }),
      status: row.status,
      openedAt: row.openedAt,
      isSystem: row.isSystem,
    };
  };

  return {
    async all() {
      const rows = await tx.orm.public.Account.where({ ledgerId }).orderBy((a) => a.createdAt.asc()).all();
      return Promise.all(rows.map(toAccount));
    },

    async info() {
      const rows = await tx.orm.public.Account.where({ ledgerId }).orderBy((a) => a.name.asc()).all();
      const infos = await Promise.all(
        rows.map(async (row) => ({
          ...(await toAccount(row)),
          subtype: row.subtype,
          ...(row.parentId !== null && { parentId: row.parentId }),
          ...(row.systemKey !== null && { systemKey: row.systemKey }),
        })),
      );
      return infos.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    },

    async create(a) {
      const currencyId = a.currency === undefined ? undefined : await currencies.repo.idOf(a.currency);
      try {
        const row = await tx.orm.public.Account.create({
          id: a.id,
          ledgerId,
          kind: a.kind,
          name: a.name,
          subtype: a.subtype,
          isSystem: a.systemKey !== undefined,
          openedAt: a.openedAt,
          createdBy: actor.userId,
          ...(currencyId !== undefined && { currencyId }),
          ...(a.parentId !== undefined && { parentId: a.parentId }),
          ...(a.systemKey !== undefined && { systemKey: a.systemKey }),
        });
        return toAccount(row);
      } catch (error) {
        // The id is a primary key shared by every ledger: a hit means the client reused an id (R15).
        const sql = findSqlError(error);
        if (sql?.sqlState === "23505" && sql.constraint?.endsWith("_pkey")) throw new IdempotencyConflictError(a.id);
        throw error;
      }
    },

    async update(id, patch) {
      const updated = await tx.orm.public.Account.where({ ledgerId, id }).updateFirst({
        ...(patch.status !== undefined && { status: patch.status }),
        ...(patch.name !== undefined && { name: patch.name }),
      });
      if (!updated) throw new StoreInvariantError(`account ${id} does not exist`);
    },

    async systemKeys() {
      const rows = await tx.orm.public.Account.where({ ledgerId }).all();
      return new Map(rows.flatMap((r) => (r.systemKey === null ? [] : [[r.systemKey, r.id] as const])));
    },
  };
}
