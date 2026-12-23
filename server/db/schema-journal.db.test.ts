import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { POSTING_SQL, worldBuilders } from "./testing/world";

const db = migratedDatabase();

const TINY = "0.000000000000000001";
const HUGE_NEGATIVE = "-99999999999999999999.999999999999999999";

const { newWorld, insertOperation, insertEntry, insertPosting, inNewEntry, insertPostedEntry, insertLot } = worldBuilders(db);

describe("journal, lots, assertions and audit schema", () => {
  it("round-trips numeric(38,18) amounts as identical decimal text", async () => {
    const w = await newWorld();
    const tiny = await insertPostedEntry(w, TINY);
    const rows = (await db.query(`SELECT amount::text AS amount, "functionalAmount"::text AS f, rate::text AS rate FROM posting WHERE "entryId" = $1 ORDER BY amount DESC`, [tiny.entryId])).rows;
    expect(rows.map((r) => r.amount)).toEqual([TINY, `-${TINY}`]);
    expect(rows.map((r) => r.f)).toEqual([TINY, `-${TINY}`]);
    expect(rows[0].rate).toBe("1.000000000000000000");

    const w2 = await newWorld();
    const huge = HUGE_NEGATIVE.slice(1);
    const big = await insertPostedEntry(w2, huge);
    const bigRows = (await db.query(`SELECT amount::text AS amount FROM posting WHERE "entryId" = $1 ORDER BY amount`, [big.entryId])).rows;
    expect(bigRows.map((r) => r.amount)).toEqual([HUGE_NEGATIVE, huge]);
  });

  it("rejects a posting that points at an entry of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const { entryId: entryOfB } = await insertPostedEntry(b);
    await expectSqlError(insertPosting(a, entryOfB, a.accountA, "1"), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a posting that points at an account of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    await expectSqlError(
      inNewEntry(a, (c, entryId) => c.query(POSTING_SQL, [newId(), a.ledgerId, entryId, b.accountA, a.currencyId, "1"])),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it("rejects a posting in a currency custom to another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const customOfB = newId();
    await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, 'XB1', 'x', 'FIAT', 2, 'test')`, [customOfB, b.ledgerId]);
    await expectSqlError(
      inNewEntry(a, (c, entryId) => c.query(POSTING_SQL, [newId(), a.ledgerId, entryId, a.accountA, customOfB, "1"])),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it("rejects a posting whose rate row belongs to another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const otherCurrency = newId();
    await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'o', 'FIAT', 2, 'test')`, [otherCurrency, `O${otherCurrency.slice(0, 7)}`]);
    const rateOfB = newId();
    await db.query(
      `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy") VALUES ($1, $2, $3, $4, 2, now(), 's', 'MANUAL', 'test')`,
      [rateOfB, b.ledgerId, b.currencyId, otherCurrency],
    );
    await expectSqlError(
      inNewEntry(a, (c, entryId) =>
        c.query(
          `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateId", "rateEffectiveAt", "rateOrigin", "createdBy", position)
           VALUES ($1, $2, $3, $4, $5, 1, 1, 1, 'table', $6, now(), 'TABLE', 'test', (SELECT count(*) FROM posting p0 WHERE p0."entryId" = $3))`,
          [newId(), a.ledgerId, entryId, a.accountA, a.currencyId, rateOfB],
        ),
      ),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it("rejects a lot whose account belongs to another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const { postingIds } = await insertPostedEntry(a);
    await expectSqlError(insertLot(a, postingIds[0], b.accountA), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a lot consumption that references a lot of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const postingOfA = (await insertPostedEntry(a)).postingIds[0];
    const postingOfB = (await insertPostedEntry(b)).postingIds[0];
    const lotOfB = await insertLot(b, postingOfB, b.accountA);
    await expectSqlError(
      db.query(`INSERT INTO lot_consumption (id, "ledgerId", "lotId", "postingId", qty, "costFunctional", "createdBy") VALUES ($1, $2, $3, $4, 1, 1, 'test')`, [newId(), a.ledgerId, lotOfB, postingOfA]),
      SQLSTATE.foreignKeyViolation,
    );
    const lotOfA = await insertLot(a, postingOfA, a.accountA);
    await expect(
      db.query(`INSERT INTO lot_consumption (id, "ledgerId", "lotId", "postingId", qty, "costFunctional", "createdBy") VALUES ($1, $2, $3, $4, 1, 1, 'test')`, [newId(), a.ledgerId, lotOfA, postingOfA]),
    ).resolves.toBeDefined();
  });

  it("rejects a balance assertion on an account of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    await expectSqlError(
      db.query(`INSERT INTO balance_assertion (id, "ledgerId", "accountId", "asOf", "nativeAmount", "createdBy") VALUES ($1, $2, $3, now(), 1, 'test')`, [newId(), a.ledgerId, b.accountA]),
      SQLSTATE.foreignKeyViolation,
    );
    await expect(
      db.query(`INSERT INTO balance_assertion (id, "ledgerId", "accountId", "asOf", "nativeAmount", "createdBy") VALUES ($1, $2, $3, now(), 1, 'test')`, [newId(), a.ledgerId, a.accountA]),
    ).resolves.toBeDefined();
  });

  it("rejects a duplicate idempotency key within a ledger but allows it across ledgers", async () => {
    const a = await newWorld();
    const b = await newWorld();
    await insertOperation(a.ledgerId, { idempotencyKey: "same-key" });
    await expectSqlError(insertOperation(a.ledgerId, { idempotencyKey: "same-key" }), SQLSTATE.uniqueViolation);
    await expect(insertOperation(b.ledgerId, { idempotencyKey: "same-key" })).resolves.toBeTypeOf("string");
  });

  it("rejects two reversals of the same operation", async () => {
    const w = await newWorld();
    const original = await insertOperation(w.ledgerId);
    await insertOperation(w.ledgerId, { reversesOperationId: original });
    await expectSqlError(insertOperation(w.ledgerId, { reversesOperationId: original }), SQLSTATE.uniqueViolation);
  });

  it("rejects a reversal that points at an operation of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const originalOfB = await insertOperation(b.ledgerId);
    await expectSqlError(insertOperation(a.ledgerId, { reversesOperationId: originalOfB }), SQLSTATE.foreignKeyViolation);
  });

  it("enforces a unique external reference per ledger only when one is given", async () => {
    const w = await newWorld();
    await insertOperation(w.ledgerId, { externalRef: null });
    await insertOperation(w.ledgerId, { externalRef: null });
    await insertOperation(w.ledgerId, { externalRef: "bank-1" });
    await expectSqlError(insertOperation(w.ledgerId, { externalRef: "bank-1" }), SQLSTATE.uniqueViolation);
  });

  it("keeps entry sequence numbers unique per ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const first = await insertPostedEntry(a);
    const seq = (await db.query(`SELECT seq::int AS seq FROM journal_entry WHERE id = $1`, [first.entryId])).rows[0].seq as number;
    await expectSqlError(insertEntry(a.ledgerId, await insertOperation(a.ledgerId), seq), SQLSTATE.uniqueViolation);
    const other = await insertPostedEntry(b);
    const otherSeq = (await db.query(`SELECT seq::int AS seq FROM journal_entry WHERE id = $1`, [other.entryId])).rows[0].seq as number;
    expect(otherSeq, "each ledger counts from 1").toBe(seq);
  });

  it("stamps the entry with the creating transaction id and the operation with the database clock", async () => {
    const w = await newWorld();
    const { entryId } = await insertPostedEntry(w);
    const operationId = (await db.query(`SELECT "operationId" FROM journal_entry WHERE id = $1`, [entryId])).rows[0].operationId as string;
    const entry = (await db.query(`SELECT "createdTxid"::text AS txid FROM journal_entry WHERE id = $1`, [entryId])).rows[0];
    expect(entry.txid).toMatch(/^\d+$/);
    const op = (await db.query(`SELECT "recordedAt" IS NOT NULL AS has FROM operation WHERE id = $1`, [operationId])).rows[0];
    expect(op.has).toBe(true);
  });

  it("chains audit rows per ledger with a unique sequence", async () => {
    const w = await newWorld();
    const insertAudit = (seq: number) =>
      db.query(
        `INSERT INTO audit_log (id, "ledgerId", "actorId", action, "entityType", "entityId", seq, "prevHash", hash) VALUES ($1, $2, 'user_1', 'CREATE', 'Operation', 'x', $3, $4, $5)`,
        [newId(), w.ledgerId, seq, "0".repeat(64), "a".repeat(64)],
      );
    await insertAudit(1);
    await expectSqlError(insertAudit(1), SQLSTATE.uniqueViolation);
  });

  it("records an import against the ledger it produced", async () => {
    const w = await newWorld();
    await db.query(`INSERT INTO import_record (id, "exportCode", "fileHash", "resultingLedgerId", "createdBy") VALUES ($1, 'EXP-1', $2, $3, 'test')`, [newId(), "f".repeat(64), w.ledgerId]);
    await expectSqlError(
      db.query(`INSERT INTO import_record (id, "exportCode", "fileHash", "resultingLedgerId", "createdBy") VALUES ($1, 'EXP-2', $2, $3, 'test')`, [newId(), "f".repeat(64), newId()]),
      SQLSTATE.foreignKeyViolation,
    );
  });
});
