import { describe, expect, it } from "vitest";
import type pg from "pg";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { POSTING_SQL, worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld } = worldBuilders(db);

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
