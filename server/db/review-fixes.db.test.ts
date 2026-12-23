import { describe, expect, it } from "vitest";
import type pg from "pg";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { POSTING_SQL, worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, insertPostedEntry, insertLot, inNewEntry } = worldBuilders(db);

const APP_ROLE = "ohmygold_app";

/** Runs `fn` in a transaction as the application role (SET LOCAL ROLE), scoped to `ledgerId`, then rolls back. */
async function asApp<T>(ledgerId: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  return db.withClient(async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(`SET LOCAL ROLE ${APP_ROLE}`);
      await c.query(`SELECT set_config('app.ledger_id', $1, true)`, [ledgerId]);
      return await fn(c);
    } finally {
      await c.query("ROLLBACK").catch(() => undefined);
    }
  });
}

async function writeOperationAndEntry(c: pg.Client, ledgerId: string, extraEntryColumns = "", extraEntryValues = ""): Promise<string> {
  const operationId = newId();
  const entryId = newId();
  await c.query(
    `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "createdBy")
     VALUES ($1::uuid, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'as app', '{}'::jsonb, 1, $1::text, 'app')`,
    [operationId, ledgerId],
  );
  const seq = (await c.query(`UPDATE ledger SET "lastSeq" = "lastSeq" + 1 WHERE id = $1 RETURNING "lastSeq"::int AS seq`, [ledgerId])).rows[0].seq as number;
  await c.query(
    `INSERT INTO journal_entry (id, "ledgerId", "operationId", "effectiveAt", kind, seq, "createdBy"${extraEntryColumns})
     VALUES ($1, $2, $3, '2026-03-01T12:00:00Z', 'POSTING', $4, 'app'${extraEntryValues})`,
    [entryId, ledgerId, operationId, seq],
  );
  return entryId;
}

describe("the entry balance check does not depend on the session scope at COMMIT", () => {
  it("still rejects an unbalanced entry after the app clears app.ledger_id", async () => {
    const w = await newWorld();
    await asApp(w.ledgerId, async (c) => {
      const entryId = await writeOperationAndEntry(c, w.ledgerId);
      for (const [account, amount] of [[w.accountA, "5"], [w.accountB, "-4"]] as const) {
        await c.query(POSTING_SQL, [newId(), w.ledgerId, entryId, account, w.currencyId, amount]);
      }
      await c.query(`SELECT set_config('app.ledger_id', '', true)`);
      await expectSqlError(c.query("SET CONSTRAINTS ALL IMMEDIATE"), SQLSTATE.checkViolation);
    });
  });

  it("still rejects an unbalanced entry after the app switches to another ledger", async () => {
    const w = await newWorld();
    const other = await newWorld();
    await asApp(w.ledgerId, async (c) => {
      const entryId = await writeOperationAndEntry(c, w.ledgerId);
      for (const [account, amount] of [[w.accountA, "5"], [w.accountB, "-4"]] as const) {
        await c.query(POSTING_SQL, [newId(), w.ledgerId, entryId, account, w.currencyId, amount]);
      }
      await c.query(`SELECT set_config('app.ledger_id', $1, true)`, [other.ledgerId]);
      await expectSqlError(c.query("SET CONSTRAINTS ALL IMMEDIATE"), SQLSTATE.checkViolation);
    });
  });
});

describe("the sealing transaction id is stamped by the database", () => {
  it("ignores a createdTxid supplied by the client", async () => {
    const w = await newWorld();
    await asApp(w.ledgerId, async (c) => {
      const entryId = await writeOperationAndEntry(c, w.ledgerId, `, "createdTxid"`, `, ((pg_current_xact_id()::text)::bigint + 1000000)::text::xid8`);
      const row = (await c.query(`SELECT "createdTxid" = pg_current_xact_id() AS stamped FROM journal_entry WHERE id = $1`, [entryId])).rows[0];
      expect(row.stamped).toBe(true);
    });
  });
});

describe("lot guards: identity, currency and lifecycle", () => {
  it("never lets a voided lot come back", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    const lotId = await insertLot(w, postingIds[0], w.accountA);
    await db.query(`UPDATE lot SET "qtyRemaining" = 0, "costRemainingFunctional" = 0, voided = true WHERE id = $1`, [lotId]);
    await expectSqlError(db.query(`UPDATE lot SET voided = false WHERE id = $1`, [lotId]), SQLSTATE.checkViolation);
    await expectSqlError(db.query(`UPDATE lot SET "qtyRemaining" = 1, "costRemainingFunctional" = 1 WHERE id = $1`, [lotId]), SQLSTATE.checkViolation);
  });

  it("still lets a reversal give quantity back to a lot that was not voided", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    const lotId = await insertLot(w, postingIds[0], w.accountA);
    await db.query(`UPDATE lot SET "qtyRemaining" = 0, "costRemainingFunctional" = 0 WHERE id = $1`, [lotId]);
    await expect(db.query(`UPDATE lot SET "qtyRemaining" = 1, "costRemainingFunctional" = 1 WHERE id = $1`, [lotId])).resolves.toBeDefined();
  });

  it("rejects a lot whose currency differs from its account's", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    const otherCurrency = newId();
    await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'Other', 'CRYPTO', 18, 'test')`, [otherCurrency, `O${otherCurrency.slice(0, 7)}`]);
    await expectSqlError(insertLot({ ...w, currencyId: otherCurrency }, postingIds[0], w.accountA), SQLSTATE.checkViolation);
  });

  it("rejects a lot whose source posting belongs to another account", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    await expectSqlError(insertLot(w, postingIds[0], w.accountB), SQLSTATE.checkViolation);
  });

  it("rejects a lot held by an account that is not an asset", async () => {
    const w = await newWorld();
    const liability = newId();
    await db.query(
      `INSERT INTO account (id, "ledgerId", kind, name, "currencyId", subtype, "openedAt", "createdBy") VALUES ($1, $2, 'LIABILITY', 'Card', $3, 'CREDIT_CARD', '2026-01-01', 'test')`,
      [liability, w.ledgerId, w.currencyId],
    );
    const postingId = newId();
    await inNewEntry(w, async (c, entryId) => {
      await c.query(POSTING_SQL, [postingId, w.ledgerId, entryId, liability, w.currencyId, "1"]);
      await c.query(POSTING_SQL, [newId(), w.ledgerId, entryId, w.accountA, w.currencyId, "-1"]);
    });
    await expectSqlError(insertLot(w, postingId, liability), SQLSTATE.checkViolation);
  });

  it("rejects a lot held since before it was acquired", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    await expectSqlError(
      db.query(
        `INSERT INTO lot (id, "ledgerId", "accountId", "currencyId", "acquiredAt", "heldSince", "qtyInitial", "qtyRemaining", "unitCostFunctional", "costRemainingFunctional", "sourcePostingId", "createdBy")
         VALUES (gen_random_uuid(), $1, $2, $3, '2026-03-01T12:00:00Z', '2026-02-01T12:00:00Z', 1, 1, 1, 1, $4, 'test')`,
        [w.ledgerId, w.accountA, w.currencyId, postingIds[0]],
      ),
      SQLSTATE.checkViolation,
    );
  });

  it("does not let heldSince change after creation", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    const lotId = await insertLot(w, postingIds[0], w.accountA);
    await expectSqlError(db.query(`UPDATE lot SET "heldSince" = '2027-01-01T00:00:00Z' WHERE id = $1`, [lotId]), SQLSTATE.checkViolation);
  });
});
