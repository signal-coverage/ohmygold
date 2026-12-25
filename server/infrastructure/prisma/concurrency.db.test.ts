import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { hasExternalDatabase } from "@/server/db/testing/harness";
import { verifyChain } from "@/server/domain";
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
  it("gives 20 concurrent postings seq 1..20 and one linear audit chain", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);

    const results = await Promise.all(Array.from({ length: 20 }, () => post(commands.income("1"))));
    expect(results.map((r) => r.seq).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

    const audit = await deps.uow.run({ ledgerId, actor: OWNER, mode: "read" }, (tx) => tx.audit.all());
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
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

});
