import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, insertOperation, insertPostedEntry, insertLot } = worldBuilders(db);

interface Fixture {
  ledgerId: string;
  ids: Record<string, string>;
}

/** One row in every append-only table of a fresh ledger. */
async function seedAppendOnlyRows(): Promise<Fixture> {
  const w = await newWorld();
  const { entryId, postingIds } = await insertPostedEntry(w);
  const postingId = postingIds[0];
  const operationId = (await db.query(`SELECT "operationId" FROM journal_entry WHERE id = $1`, [entryId])).rows[0].operationId as string;
  const lotId = await insertLot(w, postingId, w.accountA);

  const lotConsumption = newId();
  await db.query(`INSERT INTO lot_consumption (id, "ledgerId", "lotId", "postingId", qty, "costFunctional", "createdBy") VALUES ($1, $2, $3, $4, 1, 1, 'test')`, [
    lotConsumption,
    w.ledgerId,
    lotId,
    postingId,
  ]);
  const auditLog = newId();
  await db.query(
    `INSERT INTO audit_log (id, "ledgerId", "actorId", action, "entityType", "entityId", seq, "prevHash", hash) VALUES ($1, $2, 'u', 'CREATE', 'Operation', 'x', 1, $3, $4)`,
    [auditLog, w.ledgerId, "0".repeat(64), "a".repeat(64)],
  );
  const otherCurrency = newId();
  await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'o', 'FIAT', 2, 'test')`, [otherCurrency, `O${otherCurrency.slice(0, 7)}`]);
  const exchangeRate = newId();
  await db.query(
    `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy") VALUES ($1, $2, $3, $4, 2, now(), 's', 'MANUAL', 'test')`,
    [exchangeRate, w.ledgerId, w.currencyId, otherCurrency],
  );

  return {
    ledgerId: w.ledgerId,
    ids: {
      operation: operationId,
      journal_entry: entryId,
      posting: postingId,
      audit_log: auditLog,
      exchange_rate: exchangeRate,
      lot_consumption: lotConsumption,
    },
  };
}

/** A harmless-looking write per table: even setting a column to itself must be refused. */
const NOOP_UPDATE: Record<string, string> = {
  operation: "description = description",
  journal_entry: `"effectiveAt" = "effectiveAt"`,
  posting: "amount = amount",
  audit_log: "action = action",
  exchange_rate: "source = source",
  lot_consumption: "qty = qty",
};

const TABLES = Object.keys(NOOP_UPDATE);
const REJECTED = [SQLSTATE.checkViolation] as const;

describe("append-only tables", () => {
  it.each(TABLES)("%s rejects UPDATE and DELETE but accepts the row that was inserted", async (table) => {
    const { ids } = await seedAppendOnlyRows();
    await expectSqlError(db.query(`UPDATE ${table} SET ${NOOP_UPDATE[table]} WHERE id = $1`, [ids[table]]), ...REJECTED);
    await expectSqlError(db.query(`DELETE FROM ${table} WHERE id = $1`, [ids[table]]), ...REJECTED);
    const stillThere = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE id = $1`, [ids[table]]);
    expect(stillThere.rows[0].n).toBe(1);
  });

  it.each(TABLES)("%s rejects a statement that updates or deletes every row", async (table) => {
    await seedAppendOnlyRows();
    await expectSqlError(db.query(`UPDATE ${table} SET ${NOOP_UPDATE[table]}`), ...REJECTED);
    await expectSqlError(db.query(`DELETE FROM ${table}`), ...REJECTED);
  });

  it.each(TABLES)("%s rejects TRUNCATE, with and without CASCADE", async (table) => {
    await seedAppendOnlyRows();
    await expectSqlError(db.query(`TRUNCATE ${table}`), ...REJECTED, "0A000");
    await expectSqlError(db.query(`TRUNCATE ${table} CASCADE`), ...REJECTED);
    const survivors = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
    expect(survivors.rows[0].n).toBeGreaterThan(0);
  });

  it("rejects TRUNCATE ... CASCADE issued from a parent table and keeps every child row", async () => {
    const { ids } = await seedAppendOnlyRows();
    for (const parent of ["ledger", "account", "currency", "lot"]) {
      await expectSqlError(db.query(`TRUNCATE ${parent} CASCADE`), ...REJECTED);
    }
    for (const table of TABLES) {
      const row = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE id = $1`, [ids[table]]);
      expect(row.rows[0].n, `${table} must survive`).toBe(1);
    }
  });

  it("identifies the table in the error so the cause is obvious", async () => {
    const { ids } = await seedAppendOnlyRows();
    await expect(db.query(`UPDATE posting SET amount = amount WHERE id = $1`, [ids["posting"]])).rejects.toThrow(/posting is append-only/);
    await expect(db.query(`TRUNCATE audit_log`)).rejects.toThrow(/audit_log is append-only/);
  });

  it("keeps INSERT working and leaves mutable tables mutable", async () => {
    const w = await newWorld();
    await insertOperation(w.ledgerId);
    await expect(db.query(`UPDATE account SET name = 'Renamed' WHERE id = $1`, [w.accountA])).resolves.toBeDefined();
    await expect(db.query(`UPDATE ledger SET name = 'Renamed' WHERE id = $1`, [w.ledgerId])).resolves.toBeDefined();
  });
});
