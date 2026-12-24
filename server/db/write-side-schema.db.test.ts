import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, migratedDatabase, newId } from "./testing/database";
import { POSTING_SQL, worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, inNewEntry, insertPostedEntry } = worldBuilders(db);

const POSTING_AT_POSITION = `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy", position)
  VALUES ($1, $2, $3, $4, $5, $6, $6, 1, 'identity', '2026-03-01T12:00:00Z', 'DERIVED', 'test', $7)`;

async function insertAccount(
  ledgerId: string,
  currencyId: string,
  extra: { isSystem?: boolean; systemKey?: string | null } = {},
): Promise<void> {
  await db.query(
    `INSERT INTO account (id, "ledgerId", kind, name, "currencyId", subtype, "isSystem", "systemKey", "openedAt", "createdBy")
     VALUES ($1, $2, 'ASSET', 'Acct', $3, 'WALLET', $4, $5, '2026-01-01', 'test')`,
    [newId(), ledgerId, currencyId, extra.isSystem ?? false, extra.systemKey ?? null],
  );
}

describe("posting order", () => {
  it("rejects two postings of one entry at the same position", async () => {
    const w = await newWorld();
    await expectSqlError(
      inNewEntry(w, async (c, entryId) => {
        await c.query(POSTING_AT_POSITION, [newId(), w.ledgerId, entryId, w.accountA, w.currencyId, "1", 0]);
        await c.query(POSTING_AT_POSITION, [newId(), w.ledgerId, entryId, w.accountB, w.currencyId, "-1", 0]);
      }),
      SQLSTATE.uniqueViolation,
    );
  });

  it("rejects a negative position", async () => {
    const w = await newWorld();
    await expectSqlError(
      inNewEntry(w, async (c, entryId) => {
        await c.query(POSTING_AT_POSITION, [newId(), w.ledgerId, entryId, w.accountA, w.currencyId, "1", -1]);
      }),
      SQLSTATE.checkViolation,
    );
  });

  it("stores postings in the order the helper assigned", async () => {
    const w = await newWorld();
    const { entryId, postingIds } = await insertPostedEntry(w, "5");
    const rows = (await db.query(`SELECT id, position FROM posting WHERE "entryId" = $1 ORDER BY position`, [entryId])).rows;
    expect(rows.map((r) => r.id)).toEqual(postingIds);
  });

  it("rejects a zero-amount posting", async () => {
    const w = await newWorld();
    await expectSqlError(
      inNewEntry(w, async (c, entryId) => {
        await c.query(POSTING_SQL, [newId(), w.ledgerId, entryId, w.accountA, w.currencyId, "0"]);
      }),
      SQLSTATE.checkViolation,
    );
  });
});

describe("system accounts", () => {
  it("requires isSystem exactly when a systemKey is set", async () => {
    const w = await newWorld();
    await expectSqlError(insertAccount(w.ledgerId, w.currencyId, { isSystem: false, systemKey: "ROUNDING" }), SQLSTATE.checkViolation);
    await expectSqlError(insertAccount(w.ledgerId, w.currencyId, { isSystem: true, systemKey: null }), SQLSTATE.checkViolation);
    await insertAccount(w.ledgerId, w.currencyId, { isSystem: true, systemKey: "ROUNDING" });
  });

  it("allows one account per system key and ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    await insertAccount(a.ledgerId, a.currencyId, { isSystem: true, systemKey: "ROUNDING" });
    await expectSqlError(insertAccount(a.ledgerId, a.currencyId, { isSystem: true, systemKey: "ROUNDING" }), SQLSTATE.uniqueViolation);
    await insertAccount(b.ledgerId, b.currencyId, { isSystem: true, systemKey: "ROUNDING" });
  });
});

describe("reversal shape", () => {
  it("allows an entry to be reversed once", async () => {
    const w = await newWorld();
    const original = await insertPostedEntry(w);
    await insertPostedEntry(w, "1", { kind: "REVERSAL", reversesEntryId: original.entryId });
    await expectSqlError(insertPostedEntry(w, "1", { kind: "REVERSAL", reversesEntryId: original.entryId }), SQLSTATE.uniqueViolation);
  });

  it("requires reversesEntryId exactly for REVERSAL entries", async () => {
    const w = await newWorld();
    const original = await insertPostedEntry(w);
    await expectSqlError(insertPostedEntry(w, "1", { kind: "REVERSAL" }), SQLSTATE.checkViolation);
    await expectSqlError(insertPostedEntry(w, "1", { kind: "POSTING", reversesEntryId: original.entryId }), SQLSTATE.checkViolation);
  });

  it("rejects an operation that reverses or supersedes itself", async () => {
    const w = await newWorld();
    for (const column of ["reversesOperationId", "supersedesOperationId"]) {
      const id = newId();
      await expectSqlError(
        db.query(
          `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "${column}", "createdBy")
           VALUES ($1, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'x', '{}'::jsonb, 1, $3, $1, 'test')`,
          [id, w.ledgerId, `key-${id}`],
        ),
        SQLSTATE.checkViolation,
      );
    }
  });
});

describe("rate settings", () => {
  it("defaults to MANUAL and 7 days, and rejects a non-positive max age", async () => {
    const w = await newWorld();
    const row = (await db.query(`SELECT "defaultRateSource" AS s, "rateMaxAgeDays" AS d FROM ledger WHERE id = $1`, [w.ledgerId])).rows[0];
    expect(row).toEqual({ s: "MANUAL", d: 7 });
    await expectSqlError(db.query(`UPDATE ledger SET "rateMaxAgeDays" = 0 WHERE id = $1`, [w.ledgerId]), SQLSTATE.checkViolation);
  });

  it("lets the application role change the rate settings", async () => {
    const w = await newWorld();
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      await c.query(`SET LOCAL ROLE ohmygold_app`);
      await c.query(`SELECT set_config('app.ledger_id', $1, true)`, [w.ledgerId]);
      const updated = await c.query(`UPDATE ledger SET "defaultRateSource" = 'MEP', "rateMaxAgeDays" = 3 WHERE id = $1`, [w.ledgerId]);
      expect(updated.rowCount).toBe(1);
      await c.query("ROLLBACK");
    });
  });
});
