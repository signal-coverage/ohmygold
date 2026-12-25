import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, migratedDatabase, newId } from "./testing/database";
import { POSTING_SQL, worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, inNewEntry, insertPostedEntry } = worldBuilders(db);

const POSTING_AT_POSITION = `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "createdBy", position)
  VALUES ($1, $2, $3, $4, $5, $6, 'test', $7)`;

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
    await expectSqlError(insertAccount(w.ledgerId, w.currencyId, { isSystem: false, systemKey: "OPENING_BALANCES" }), SQLSTATE.checkViolation);
    await expectSqlError(insertAccount(w.ledgerId, w.currencyId, { isSystem: true, systemKey: null }), SQLSTATE.checkViolation);
    await insertAccount(w.ledgerId, w.currencyId, { isSystem: true, systemKey: "OPENING_BALANCES" });
  });

  it("allows one account per system key and ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    await insertAccount(a.ledgerId, a.currencyId, { isSystem: true, systemKey: "OPENING_BALANCES" });
    await expectSqlError(insertAccount(a.ledgerId, a.currencyId, { isSystem: true, systemKey: "OPENING_BALANCES" }), SQLSTATE.uniqueViolation);
    await insertAccount(b.ledgerId, b.currencyId, { isSystem: true, systemKey: "OPENING_BALANCES" });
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
