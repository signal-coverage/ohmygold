import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { type Db, createDb } from "@/server/db/client";
import { type TestDatabase, startTestDatabase } from "./harness";

let database: TestDatabase;
let db: Db;

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDb(database.url);
});

afterAll(async () => {
  await db?.close();
  await database?.close();
});

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: database.url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

describe("test database harness", () => {
  it("round-trips numeric(38,18) as exact decimal text", async () => {
    await withClient(async (c) => {
      await c.query("CREATE TABLE harness_amount (id serial PRIMARY KEY, amount numeric(38,18) NOT NULL)");
      const exact = "12345678901234567890.123456789012345678";
      const tiny = "0.000000000000000001";
      await c.query("INSERT INTO harness_amount (amount) VALUES ($1), ($2)", [exact, tiny]);
      const rows = (await c.query("SELECT amount::text AS amount FROM harness_amount ORDER BY id")).rows;
      expect(rows.map((r) => r.amount)).toEqual([exact, tiny]);
    });
  });

  it("scopes set_config to the transaction and offers advisory locks through the Prisma client", async () => {
    const seen = await db.transaction(async (tx) => {
      await tx.execute(tx.raw.sql`SELECT set_config('app.ledger_id', 'ledger-a', true)`.affectedCount().build());
      await tx.execute(tx.raw.sql`SELECT pg_advisory_xact_lock(42)`.affectedCount().build());
      const rows: { v: string }[] = [];
      for await (const r of tx.query(tx.raw.sql`SELECT current_setting('app.ledger_id', true) AS v`.returnsRow({ v: "pg/text@1" }).build())) {
        rows.push(r as { v: string });
      }
      return rows[0]?.v;
    });
    expect(seen).toBe("ledger-a");
    const after = await withClient(async (c) => (await c.query("SELECT current_setting('app.ledger_id', true) AS v")).rows[0].v);
    expect(after === null || after === "").toBe(true);
  });

  it("enforces privileges and row-level security for a non-owner role inside a transaction", async () => {
    await withClient(async (c) => {
      await c.query("CREATE TABLE harness_rls (id int PRIMARY KEY, ledger text NOT NULL)");
      await c.query("INSERT INTO harness_rls (id, ledger) VALUES (1, 'a'), (2, 'b')");
      await c.query("CREATE ROLE harness_app NOLOGIN");
      await c.query("GRANT SELECT, INSERT ON harness_rls TO harness_app");
      await c.query("ALTER TABLE harness_rls ENABLE ROW LEVEL SECURITY");
      await c.query(
        "CREATE POLICY isolate ON harness_rls USING (ledger = current_setting('app.ledger_id', true)) WITH CHECK (ledger = current_setting('app.ledger_id', true))",
      );

      // SET LOCAL ROLE is required: a session-level SET ROLE breaks the embedded server's own background work.
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE harness_app");
      await c.query("SELECT set_config('app.ledger_id', 'a', true)");
      expect((await c.query("SELECT ledger FROM harness_rls")).rows.map((r) => r.ledger)).toEqual(["a"]);
      await c.query("SAVEPOINT s1");
      await expect(c.query("INSERT INTO harness_rls (id, ledger) VALUES (3, 'b')")).rejects.toThrow(/row-level security/);
      await c.query("ROLLBACK TO s1");
      await expect(c.query("DELETE FROM harness_rls")).rejects.toThrow(/permission denied/);
      await c.query("ROLLBACK");
    });
  });
});
