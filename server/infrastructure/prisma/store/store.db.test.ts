import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/application/ports";
import { SEEDED, seedLedgerVia } from "@/server/application/testing/fixtures";
import { runStoreContract } from "@/server/application/testing/store-contract";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase, newId } from "@/server/db/testing/database";
import { findSqlError } from "@/server/infrastructure/prisma/errors";
import type { DbTx } from "@/server/infrastructure/prisma/types";
import { createUnitOfWork } from "@/server/infrastructure/prisma/unit-of-work";

const database = migratedDatabase();

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

const applicationUnitOfWork = () => createUnitOfWork(db, { assumeRole: "ohmygold_app" });

// Part 1 of the store: ledger, members, currencies, accounts, rates.
runStoreContract(
  "prisma (core)",
  async () => {
    const unitOfWork = applicationUnitOfWork();
    return { unitOfWork, seedLedger: () => seedLedgerVia(unitOfWork), close: async () => {} };
  },
  ["core"],
);

/** Runs `fn` on a transaction that is the application role with the given scope, outside the store. */
async function asApplication<T>(scope: { ledgerId: string; userId: string }, fn: (tx: DbTx) => PromiseLike<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(tx.raw.sql`SELECT set_config('role', 'ohmygold_app', true) AS v`.returnsRow({ v: "pg/text@1" }).build());
    await tx.query(tx.raw.sql`SELECT set_config('app.user_id', ${scope.userId}, true) AS v`.returnsRow({ v: "pg/text@1" }).build());
    await tx.query(tx.raw.sql`SELECT set_config('app.ledger_id', ${scope.ledgerId}, true) AS v`.returnsRow({ v: "pg/text@1" }).build());
    return await fn(tx);
  });
}

describe("prisma store, part 1", () => {
  const actor: Actor = { userId: "u1" };

  it("moves lastSeq by exactly one and returns a JS number", async () => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const seq = await unitOfWork.run({ ledgerId, actor, mode: "write" }, (tx) => tx.ledgers.bumpSeq());
    expect(seq).toBe(1);
    expect(typeof seq).toBe("number");
    const [row] = await database.query(`SELECT "lastSeq"::text AS seq FROM ledger WHERE id = $1`, [ledgerId]).then((r) => r.rows);
    expect(row.seq).toBe("1");
  });

  it("hides one ledger's own currencies from another ledger", async () => {
    const unitOfWork = applicationUnitOfWork();
    const mine = await seedLedgerVia(unitOfWork, actor);
    const other = await seedLedgerVia(unitOfWork, { userId: "u2" });
    await database.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, 'XMY', 'Mine', 'CRYPTO', 4, 'test')`, [newId(), mine.ledgerId]);
    const inMine = await unitOfWork.run({ ledgerId: mine.ledgerId, actor, mode: "read" }, (tx) => tx.currencies.all());
    const inOther = await unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "read" }, (tx) => tx.currencies.all());
    expect(inMine.map((c) => c.code)).toContain("XMY");
    expect(inOther.map((c) => c.code)).not.toContain("XMY");
    await expect(unitOfWork.run({ ledgerId: other.ledgerId, actor: other.actor, mode: "read" }, (tx) => tx.currencies.idOf("XMY"))).rejects.toThrow();
  });

  it("refuses to let the application insert a system currency", async () => {
    const { ledgerId } = await seedLedgerVia(applicationUnitOfWork(), actor);
    const attempt = asApplication({ ledgerId, userId: actor.userId }, (tx) =>
      tx.execute(tx.raw.sql`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES (${randomUUID()}, 'ZZZ', 'Nope', 'FIAT', 2, 'u1')`.affectedCount().build()),
    );
    const error = await attempt.catch((e: unknown) => e);
    expect(findSqlError(error)?.sqlState).toMatch(/^(42501|23514)$/);
  });

  it("does not let a member see another ledger's accounts", async () => {
    const unitOfWork = applicationUnitOfWork();
    const mine = await seedLedgerVia(unitOfWork, actor);
    const other = await seedLedgerVia(unitOfWork, { userId: "u2" });
    const names = await unitOfWork.run({ ledgerId: mine.ledgerId, actor, mode: "read" }, async (tx) => (await tx.accounts.all()).map((a) => a.name));
    expect(names).toContain(SEEDED.cashArs);
    const leaked = await asApplication({ ledgerId: mine.ledgerId, userId: actor.userId }, (tx) =>
      tx.query(tx.raw.sql`SELECT count(*)::text AS n FROM account WHERE "ledgerId" = ${other.ledgerId}`.returnsRow({ n: "pg/text@1" }).build()),
    );
    expect(leaked[0]?.n).toBe("0");
  });
});
