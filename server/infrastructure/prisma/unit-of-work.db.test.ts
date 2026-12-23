import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConcurrencyError, ForbiddenError, NotAMemberError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase, newId } from "@/server/db/testing/database";
import { worldBuilders } from "@/server/db/testing/world";
import { StoreConstraintError } from "@/server/infrastructure/prisma/errors";
import type { DbTx } from "@/server/infrastructure/prisma/types";
import { createUnitOfWork } from "@/server/infrastructure/prisma/unit-of-work";

const database = migratedDatabase();
const builders = worldBuilders(database);

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

const stub = {} as LedgerTx;
const sqlError = (sqlState: string) => ({ kind: "sql_query", name: "SqlQueryError", sqlState, message: `injected ${sqlState}` });

/** A unit of work whose `LedgerTx` is a stub, so these tests exercise only the transaction envelope. */
function envelope(opts: { assumeRole?: string } = {}) {
  const seen: { tx?: DbTx } = {};
  const unitOfWork = createUnitOfWork(db, { ...opts, retryDelayMs: 0, createTx: (tx) => ((seen.tx = tx), stub) });
  return { unitOfWork, seen };
}

async function ledgerWith(members: Record<string, "OWNER" | "EDITOR" | "VIEWER">) {
  const w = await builders.newWorld();
  for (const [userId, role] of Object.entries(members)) {
    await database.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", role, "createdBy") VALUES ($1, $2, $3, $4, 'test')`, [newId(), w.ledgerId, userId, role]);
  }
  return w;
}

const setting = async (tx: DbTx, name: string) =>
  (await tx.query(tx.raw.sql`SELECT current_setting(${name}, true) AS v`.returnsRow({ v: "pg/text@1" }).build()))[0]?.v;

describe.each([
  ["as the database owner", undefined],
  ["as the application role (RLS applies)", "ohmygold_app"],
])("unit of work, %s", (_label, assumeRole) => {
  const actor = (userId: string): Actor => ({ userId });

  it("runs a read for a member and returns what the callback returns", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork } = envelope(assumeRole ? { assumeRole } : {});
    await expect(unitOfWork.run({ ledgerId: w.ledgerId, actor: actor("u1"), mode: "read" }, async () => "result")).resolves.toBe("result");
  });

  it("rejects an actor who is not a member, in read and write mode", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork } = envelope(assumeRole ? { assumeRole } : {});
    for (const mode of ["read", "write"] as const) {
      await expect(unitOfWork.run({ ledgerId: w.ledgerId, actor: actor("stranger"), mode }, async () => "never")).rejects.toBeInstanceOf(NotAMemberError);
    }
  });

  it("lets OWNER and EDITOR write and refuses a VIEWER", async () => {
    const w = await ledgerWith({ owner: "OWNER", editor: "EDITOR", viewer: "VIEWER" });
    const { unitOfWork } = envelope(assumeRole ? { assumeRole } : {});
    const write = (userId: string) => unitOfWork.run({ ledgerId: w.ledgerId, actor: actor(userId), mode: "write" }, async () => userId);
    await expect(write("owner")).resolves.toBe("owner");
    await expect(write("editor")).resolves.toBe("editor");
    await expect(write("viewer")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(unitOfWork.run({ ledgerId: w.ledgerId, actor: actor("viewer"), mode: "read" }, async () => "ok")).resolves.toBe("ok");
  });

  it("carries the actor and the ledger as transaction-local settings, so row level security can use them", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork, seen } = envelope(assumeRole ? { assumeRole } : {});
    const inside = await unitOfWork.run({ ledgerId: w.ledgerId, actor: actor("u1"), mode: "read" }, async () => ({
      user: await setting(seen.tx!, "app.user_id"),
      ledger: await setting(seen.tx!, "app.ledger_id"),
      role: await setting(seen.tx!, "role"),
    }));
    expect(inside).toMatchObject({ user: "u1", ledger: w.ledgerId });
    if (assumeRole) expect(inside.role).toBe(assumeRole);
    else expect(inside.role).not.toBe("ohmygold_app");
    const outside = await db.query(db.raw.sql`SELECT current_setting('app.ledger_id', true) AS v`.returnsRow({ v: "pg/text@1" }).build());
    expect(outside[0]?.v ?? "").toBe("");
  });

  it("lets a ledger be created by someone who is not a member yet, with the new id in scope", async () => {
    const ledgerId = newId();
    const { unitOfWork, seen } = envelope(assumeRole ? { assumeRole } : {});
    const scoped = await unitOfWork.run({ ledgerId, actor: actor("creator"), mode: "create" }, async () => setting(seen.tx!, "app.ledger_id"));
    expect(scoped).toBe(ledgerId);
  });
});

describe("unit of work envelope", () => {
  const actor: Actor = { userId: "u1" };

  it("starts a read-only repeatable-read snapshot when asked", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork, seen } = envelope();
    const inside = await unitOfWork.run(
      { ledgerId: w.ledgerId, actor, mode: "read" },
      async () => ({ readOnly: await setting(seen.tx!, "transaction_read_only"), level: await setting(seen.tx!, "transaction_isolation") }),
      { isolation: "REPEATABLE_READ_READ_ONLY" },
    );
    expect(inside).toEqual({ readOnly: "on", level: "repeatable read" });
  });

  it("rolls back what the callback wrote when it throws, and rethrows the same error", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork, seen } = envelope();
    const failure = new ValidationError(["nope"]);
    await expect(
      unitOfWork.run({ ledgerId: w.ledgerId, actor, mode: "write" }, async () => {
        await seen.tx!.execute(seen.tx!.raw.sql`UPDATE ledger SET name = 'changed' WHERE id = ${w.ledgerId}`.affectedCount().build());
        throw failure;
      }),
    ).rejects.toBe(failure);
    const [row] = await database.query(`SELECT name FROM ledger WHERE id = $1`, [w.ledgerId]).then((r) => r.rows);
    expect(row.name).toBe("Test");
  });

  it("maps a database rejection to StoreConstraintError", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork, seen } = envelope();
    const error = await unitOfWork
      .run({ ledgerId: w.ledgerId, actor, mode: "write" }, async () => seen.tx!.query(seen.tx!.raw.sql`SELECT (1 / 0)::text AS v`.returnsRow({ v: "pg/text@1" }).build()))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StoreConstraintError);
    expect(error).toMatchObject({ sqlState: "22012" });
  });

  it.each(["40001", "40P01"])("retries a %s failure and returns the result of the attempt that succeeds", async (state) => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork } = envelope();
    let attempts = 0;
    const result = await unitOfWork.run({ ledgerId: w.ledgerId, actor, mode: "write" }, async () => {
      attempts += 1;
      if (attempts < 3) throw sqlError(state);
      return "done";
    });
    expect(result).toBe("done");
    expect(attempts).toBe(3);
  });

  it("gives up after three retries with a ConcurrencyError", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork } = envelope();
    let attempts = 0;
    await expect(
      unitOfWork.run({ ledgerId: w.ledgerId, actor, mode: "write" }, async () => {
        attempts += 1;
        throw sqlError("40001");
      }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(attempts).toBe(4);
  });

  it("does not retry an application error", async () => {
    const w = await ledgerWith({ u1: "OWNER" });
    const { unitOfWork } = envelope();
    let attempts = 0;
    await expect(
      unitOfWork.run({ ledgerId: w.ledgerId, actor, mode: "write" }, async () => {
        attempts += 1;
        throw new StoreInvariantError("broken");
      }),
    ).rejects.toBeInstanceOf(StoreInvariantError);
    expect(attempts).toBe(1);
  });
});
