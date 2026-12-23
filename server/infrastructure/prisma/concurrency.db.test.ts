import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { hasExternalDatabase } from "@/server/db/testing/harness";
import { InsufficientLotsError, verifyChain } from "@/server/domain";
import { bootstrapLedger, OWNER, realDeps } from "@/server/infrastructure/prisma/testing/world";

// Overlapping transactions need a server with real connections: the embedded PGlite serves one at a time.
// Run with TEST_DATABASE_URL pointing at a Postgres you can create databases on.
const database = migratedDatabase();

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

/** Counts through the application's own pool: a second client would open one more connection while the pool is busy. */
async function countIncomeOperations(ledgerId: string): Promise<number> {
  const row = await db.transaction((tx) =>
    tx.query(tx.raw.sql`SELECT count(*)::text AS v FROM operation WHERE "ledgerId"::text = ${ledgerId} AND type = 'INCOME'`.returnsRow({ v: "pg/text@1" }).build()),
  );
  return Number(row[0]?.v);
}

describe.skipIf(!hasExternalDatabase())("write side, concurrent callers (real Postgres only)", () => {
  it("gives 20 concurrent postings seq 1..20, one linear audit chain and no negative lot", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);

    const results = await Promise.all(Array.from({ length: 20 }, () => post(commands.income("1"))));
    expect(results.map((r) => r.seq).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const { audit, lots } = await deps.uow.run({ ledgerId, actor: OWNER, mode: "read" }, async (tx) => ({ audit: await tx.audit.all(), lots: await tx.lots.all() }));
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
    expect(lots).toHaveLength(20);
    expect(lots.every((l) => l.qtyRemaining.greaterThanOrEqualTo(0))).toBe(true);
    expect((await runIntegrityCheck(deps, { ledgerId, actor })).findings).toEqual([]);
  });

  it("creates exactly one operation when 10 callers send the same key and payload at once", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, commands, post } = await bootstrapLedger(deps);
    const command = commands.income("7");

    const results = await Promise.all(Array.from({ length: 10 }, () => post(command)));
    expect(new Set(results.map((r) => r.operationId)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await countIncomeOperations(ledgerId)).toBe(1);
  });

  it("never lets two concurrent expenses spend more than a lot holds", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);
    await post(commands.income("10"));

    const outcomes = await Promise.allSettled([post(commands.expense("6")), post(commands.expense("6"))]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const failed = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
    expect(failed).toHaveLength(1);
    expect(failed[0]?.reason).toBeInstanceOf(InsufficientLotsError);

    const lots = await deps.uow.run({ ledgerId, actor, mode: "read" }, (tx) => tx.lots.all());
    expect(lots.map((l) => l.qtyRemaining.toFixed())).toEqual(["4"]);
  });
});
