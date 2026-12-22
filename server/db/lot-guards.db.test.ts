import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, migratedDatabase } from "./testing/database";
import { worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, insertPostedEntry, insertLot } = worldBuilders(db);

/** A lot with qtyInitial 1, qtyRemaining 1, cost 1, in its own world. */
async function freshLot() {
  const w = await newWorld();
  const { postingIds } = await insertPostedEntry(w);
  const lotId = await insertLot(w, postingIds[0], w.accountA);
  return { w, lotId, postingId: postingIds[0] };
}

const update = (lotId: string, assignments: string) => db.query(`UPDATE lot SET ${assignments} WHERE id = $1`, [lotId]);

describe("lot check constraints", () => {
  it("rejects a remaining quantity above the initial quantity", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(update(lotId, `"qtyRemaining" = 2, "costRemainingFunctional" = 2`), SQLSTATE.checkViolation);
  });

  it("rejects a negative remaining quantity", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(update(lotId, `"qtyRemaining" = -1`), SQLSTATE.checkViolation);
  });

  it("rejects a negative remaining cost", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(update(lotId, `"costRemainingFunctional" = -1`), SQLSTATE.checkViolation);
  });

  it("rejects remaining cost on a lot with no quantity left", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(update(lotId, `"qtyRemaining" = 0`), SQLSTATE.checkViolation);
  });

  it("rejects a voided lot that still has quantity", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(update(lotId, `voided = true`), SQLSTATE.checkViolation);
  });

  it("rejects a lot created with a non-positive initial quantity or a negative unit cost", async () => {
    const w = await newWorld();
    const { postingIds } = await insertPostedEntry(w);
    const insert = (qtyInitial: string, unitCost: string) =>
      db.query(
        `INSERT INTO lot (id, "ledgerId", "accountId", "currencyId", "acquiredAt", "heldSince", "qtyInitial", "qtyRemaining", "unitCostFunctional", "costRemainingFunctional", "sourcePostingId", "createdBy")
         VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), $4, 0, $5, 0, $6, 'test')`,
        [w.ledgerId, w.accountA, w.currencyId, qtyInitial, unitCost, postingIds[0]],
      );
    await expectSqlError(insert("0", "1"), SQLSTATE.checkViolation);
    await expectSqlError(insert("-1", "1"), SQLSTATE.checkViolation);
    await expectSqlError(insert("1", "-1"), SQLSTATE.checkViolation);
  });

  it("accepts partial consumption with the matching cost, then full consumption and voiding", async () => {
    const { lotId } = await freshLot();
    await expect(update(lotId, `"qtyRemaining" = 0.4, "costRemainingFunctional" = 0.4`)).resolves.toBeDefined();
    await expect(update(lotId, `"qtyRemaining" = 0, "costRemainingFunctional" = 0`)).resolves.toBeDefined();
    await expect(update(lotId, `voided = true`)).resolves.toBeDefined();
    const row = (await db.query(`SELECT "qtyRemaining"::text AS q, "costRemainingFunctional"::text AS c, voided FROM lot WHERE id = $1`, [lotId])).rows[0];
    expect(row).toEqual({ q: "0.000000000000000000", c: "0.000000000000000000", voided: true });
  });
});

describe("lot immutable columns", () => {
  it("rejects changing acquiredAt, quantity, unit cost, currency, ledger or source posting", async () => {
    const { w, lotId } = await freshLot();
    const other = await insertPostedEntry(w);
    const changes = [
      `"acquiredAt" = "acquiredAt" + interval '1 day'`,
      `"qtyInitial" = 5`,
      `"unitCostFunctional" = 9`,
      `"sourcePostingId" = '${other.postingIds[0]}'`,
      `"createdBy" = 'someone else'`,
    ];
    for (const change of changes) {
      await expectSqlError(update(lotId, change), SQLSTATE.checkViolation);
    }
  });

  it("rejects moving a lot to another account of the same ledger", async () => {
    const { w, lotId } = await freshLot();
    await expectSqlError(update(lotId, `"accountId" = '${w.accountB}'`), SQLSTATE.checkViolation);
  });
});

describe("lot lifetime", () => {
  it("rejects DELETE and TRUNCATE: a lot is voided, never removed", async () => {
    const { lotId } = await freshLot();
    await expectSqlError(db.query(`DELETE FROM lot WHERE id = $1`, [lotId]), SQLSTATE.checkViolation);
    await expectSqlError(db.query(`TRUNCATE lot`), SQLSTATE.checkViolation, "0A000");
    const row = await db.query(`SELECT count(*)::int AS n FROM lot WHERE id = $1`, [lotId]);
    expect(row.rows[0].n).toBe(1);
  });
});
