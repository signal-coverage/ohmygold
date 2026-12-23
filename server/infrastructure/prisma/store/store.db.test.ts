import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor } from "@/server/application/ports";
import { newEntry, newOperation, SEEDED, seedLedgerVia } from "@/server/application/testing/fixtures";
import { runStoreContract } from "@/server/application/testing/store-contract";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase, newId } from "@/server/db/testing/database";
import { d } from "@/server/domain";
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

// The whole store: the same suite the in-memory fake passes.
runStoreContract(
  "prisma",
  async () => {
    const unitOfWork = applicationUnitOfWork();
    return { unitOfWork, seedLedger: () => seedLedgerVia(unitOfWork), close: async () => {} };
  },
  ["core", "journal"],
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

describe("prisma store, part 2", () => {
  const actor: Actor = { userId: "u1" };

  const accountsOf = async (unitOfWork: ReturnType<typeof applicationUnitOfWork>, ledgerId: string) =>
    unitOfWork.run({ ledgerId, actor, mode: "read" }, async (tx) => {
      const all = await tx.accounts.all();
      const id = (name: string) => all.find((a) => a.name === name)!.id;
      return { cash: id(SEEDED.cashArs), salary: id(SEEDED.salary) };
    });

  const rowCounts = async (ledgerId: string) => {
    const count = async (table: string) => (await database.query(`SELECT count(*)::int AS n FROM ${table} WHERE "ledgerId" = $1`, [ledgerId])).rows[0].n as number;
    return { operations: await count("operation"), entries: await count("journal_entry"), postings: await count("posting"), audit: await count("audit_log") };
  };

  it("round-trips the smallest and the widest amounts as the same decimal text", async () => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const widest = "99999999999999999999.999999999999999999";
    const smallest = "0.000000000000000001";
    const operation = newOperation({ type: "INCOME" });
    const eth = { code: "ETH", kind: "CRYPTO", scale: 18 } as const;
    await unitOfWork.run({ ledgerId, actor, mode: "write" }, async (tx) => {
      const { salary } = await (async () => {
        const all = await tx.accounts.all();
        return { salary: all.find((a) => a.name === SEEDED.salary)!.id };
      })();
      const wallet = (await tx.accounts.create({ id: randomUUID(), kind: "ASSET", name: "Cold ETH", subtype: "WALLET", currency: "ETH", openedAt: "2026-01-01" })).id;
      await tx.operations.insert(operation);
      await tx.entries.insert(
        newEntry({
          operationId: operation.id,
          seq: await tx.ledgers.bumpSeq(),
          postings: [
            { accountId: wallet, currency: eth, amount: smallest, functionalAmount: "0", rate: "1" },
            { accountId: salary, currency: eth, amount: `-${smallest}`, functionalAmount: "0", rate: "1" },
            { accountId: wallet, currency: eth, amount: widest, functionalAmount: "99999999999999999999.99", rate: "1" },
            { accountId: salary, currency: eth, amount: `-${widest}`, functionalAmount: "-99999999999999999999.99", rate: "1" },
          ],
        }),
      );
    });
    const stored = await unitOfWork.run({ ledgerId, actor, mode: "read" }, (tx) => tx.entries.forOperation(operation.id));
    expect(stored?.postings.map((p) => p.amount.toFixed())).toEqual([smallest, `-${smallest}`, widest, `-${widest}`]);
  });

  it("gives two entries of one transaction consecutive seqs", async () => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const { cash, salary } = await accountsOf(unitOfWork, ledgerId);
    await unitOfWork.run({ ledgerId, actor, mode: "write" }, async (tx) => {
      for (const amount of ["1", "2"]) {
        const operation = newOperation();
        await tx.operations.insert(operation);
        await tx.entries.insert(newEntry({ operationId: operation.id, seq: await tx.ledgers.bumpSeq(), postings: [{ accountId: cash, amount }, { accountId: salary, amount: `-${amount}` }] }));
      }
    });
    const seqs = await unitOfWork.run({ ledgerId, actor, mode: "read" }, async (tx) => (await tx.entries.all()).map((e) => e.seq));
    expect(seqs).toEqual([1, 2]);
  });

  it("stamps recordedAt from the database clock and the audit instant from the injected one", async () => {
    const instant = new Date("2031-05-06T07:08:09.123Z");
    const unitOfWork = createUnitOfWork(db, { assumeRole: "ohmygold_app", clock: { now: () => instant, wallNow: () => instant } });
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const operation = newOperation();
    const startedAt = Date.now();
    const [stored, audited] = await unitOfWork.run({ ledgerId, actor, mode: "write" }, async (tx) => {
      await tx.operations.insert(operation);
      const row = await tx.audit.append({ actorId: actor.userId, action: "TEST", entityType: "operation", entityId: operation.id });
      return [await tx.operations.get(operation.id), row] as const;
    });
    expect(stored?.recordedAt.getTime()).toBeGreaterThanOrEqual(startedAt - 5_000);
    expect(stored?.recordedAt.getTime()).toBeLessThan(instant.getTime());
    expect(stored?.createdBy).toBe(actor.userId);
    expect(audited.at.toISOString()).toBe(instant.toISOString());
  });

  it.each([
    ["an entry that does not balance", [["1"], ["-2"]]],
    ["an entry with a single posting", [["1"]]],
  ])("refuses %s at COMMIT and leaves no operation, entry, posting or audit row behind", async (_label, amounts) => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const { cash, salary } = await accountsOf(unitOfWork, ledgerId);
    const before = await rowCounts(ledgerId);
    const operation = newOperation();
    const error = await unitOfWork
      .run({ ledgerId, actor, mode: "write" }, async (tx) => {
        await tx.operations.insert(operation);
        await tx.entries.insert(newEntry({ operationId: operation.id, seq: await tx.ledgers.bumpSeq(), postings: amounts.map(([amount], i) => ({ accountId: i === 0 ? cash : salary, amount: amount! })) }));
        await tx.audit.append({ actorId: actor.userId, action: "TEST", entityType: "operation", entityId: operation.id });
      })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "STORE_CONSTRAINT", sqlState: "23514" });
    expect(await rowCounts(ledgerId)).toEqual(before);
    const [{ seq }] = (await database.query(`SELECT "lastSeq"::text AS seq FROM ledger WHERE id = $1`, [ledgerId])).rows;
    expect(seq).toBe("0");
  });

  it("fails a dry run on the checks that normally wait for COMMIT", async () => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const { cash, salary } = await accountsOf(unitOfWork, ledgerId);
    const operation = newOperation();
    const error = await unitOfWork
      .run(
        { ledgerId, actor, mode: "write" },
        async (tx) => {
          await tx.operations.insert(operation);
          await tx.entries.insert(newEntry({ operationId: operation.id, seq: await tx.ledgers.bumpSeq(), postings: [{ accountId: cash, amount: "1" }, { accountId: salary, amount: "-2" }] }));
        },
        { dryRun: true },
      )
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "STORE_CONSTRAINT", sqlState: "23514" });
    expect(await rowCounts(ledgerId)).toEqual({ operations: 0, entries: 0, postings: 0, audit: 0 });
  });

  it("applies a lot update to the three mutable columns and nothing else", async () => {
    const unitOfWork = applicationUnitOfWork();
    const { ledgerId } = await seedLedgerVia(unitOfWork, actor);
    const { cash, salary } = await accountsOf(unitOfWork, ledgerId);
    const lotId = randomUUID();
    const operation = newOperation();
    const entry = newEntry({ operationId: operation.id, seq: 1, postings: [{ accountId: cash, amount: "10" }, { accountId: salary, amount: "-10" }] });
    await unitOfWork.run({ ledgerId, actor, mode: "write" }, async (tx) => {
      await tx.operations.insert(operation);
      await tx.ledgers.bumpSeq();
      await tx.entries.insert(entry);
      await tx.lots.insert(
        { id: lotId, accountId: cash, currency: "ARS", acquiredAt: entry.effectiveAt, heldSince: entry.effectiveAt, qtyInitial: d("10"), qtyRemaining: d("10"), unitCostFunctional: d("1"), costRemainingFunctional: d("10"), sourcePostingRef: "posting#0", voided: false },
        entry.postings[0]!.id,
      );
    });
    const snapshot = async () => (await database.query(`SELECT to_jsonb(l) - ARRAY['qtyRemaining', 'costRemainingFunctional', 'voided'] AS fixed FROM lot l WHERE id = $1`, [lotId])).rows[0].fixed;
    const fixedBefore = await snapshot();
    await unitOfWork.run({ ledgerId, actor, mode: "write" }, async (tx) => {
      const [lot] = await tx.lots.all();
      await tx.lots.apply([{ ...lot!, qtyRemaining: d("0"), costRemainingFunctional: d("0"), voided: true }]);
    });
    expect(await snapshot()).toEqual(fixedBefore);
  });
});
