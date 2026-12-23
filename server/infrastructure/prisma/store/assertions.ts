import type { LedgerTx } from "@/server/application/ports";
import { fromDbDecimal, toDbDecimal } from "@/server/infrastructure/prisma/mappers";
import type { DbTx, StoreEnv } from "@/server/infrastructure/prisma/types";

export function createAssertions(tx: DbTx, env: StoreEnv): LedgerTx["assertions"] {
  const { ledgerId, actor, clock } = env;

  return {
    // Select-then-write is safe: the run holds the ledger lock, so nobody else inserts the same (account, asOf) meanwhile.
    async upsert(a) {
      const where = { ledgerId, accountId: a.accountId, asOf: a.asOf };
      const existing = await tx.orm.public.BalanceAssertion.where(where).first();
      if (existing) {
        await tx.orm.public.BalanceAssertion.where({ ledgerId, id: existing.id }).updateFirst({
          nativeAmount: toDbDecimal(a.nativeAmount),
          evidenceRef: a.evidenceRef ?? null,
        });
        return;
      }
      await tx.orm.public.BalanceAssertion.create({
        id: a.id,
        ledgerId,
        accountId: a.accountId,
        asOf: a.asOf,
        nativeAmount: toDbDecimal(a.nativeAmount),
        createdAt: clock.now(),
        createdBy: actor.userId,
        ...(a.evidenceRef !== undefined && { evidenceRef: a.evidenceRef }),
      });
    },

    async all() {
      const rows = await tx.orm.public.BalanceAssertion.where({ ledgerId }).orderBy((a) => a.asOf.asc()).all();
      return rows.map((row) => ({
        accountId: row.accountId,
        asOf: row.asOf,
        nativeAmount: fromDbDecimal(row.nativeAmount),
        ...(row.evidenceRef !== null && { evidenceRef: row.evidenceRef }),
      }));
    },
  };
}
