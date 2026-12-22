import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";

const db = migratedDatabase();

const TINY = "0.000000000000000001";
const HUGE_NEGATIVE = "-99999999999999999999.999999999999999999";

interface World {
  ledgerId: string;
  currencyId: string;
  accountA: string;
  accountB: string;
}

/** A ledger whose functional currency has 18 decimals and two ASSET accounts in it (rate 1 everywhere). */
async function newWorld(): Promise<World> {
  const currencyId = newId();
  await db.query(
    `INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'Test', 'CRYPTO', 18, 'test')`,
    [currencyId, `T${currencyId.slice(0, 7)}`],
  );
  const ledgerId = newId();
  await db.query(
    `INSERT INTO ledger (id, name, "functionalCurrencyId", timezone, "createdBy") VALUES ($1, 'Test', $2, 'UTC', 'test')`,
    [ledgerId, currencyId],
  );
  const account = async (name: string) => {
    const id = newId();
    await db.query(
      `INSERT INTO account (id, "ledgerId", kind, name, "currencyId", subtype, "openedAt", "createdBy") VALUES ($1, $2, 'ASSET', $3, $4, 'WALLET', '2026-01-01', 'test')`,
      [id, ledgerId, name, currencyId],
    );
    return id;
  };
  return { ledgerId, currencyId, accountA: await account("A"), accountB: await account("B") };
}

let seqCounter = 0;
const nextSeq = () => ++seqCounter;

interface OperationOptions {
  idempotencyKey?: string;
  externalRef?: string | null;
  reversesOperationId?: string | null;
}

async function insertOperation(ledgerId: string, opts: OperationOptions = {}): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, "externalRef", payload, "ruleVersion", "idempotencyKey", "reversesOperationId", "createdBy")
     VALUES ($1, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'test', $3, '{}'::jsonb, 1, $4, $5, 'test')`,
    [id, ledgerId, opts.externalRef ?? null, opts.idempotencyKey ?? `key-${id}`, opts.reversesOperationId ?? null],
  );
  return id;
}

async function insertEntry(ledgerId: string, operationId: string, seq = nextSeq()): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO journal_entry (id, "ledgerId", "operationId", "effectiveAt", kind, seq, "createdBy") VALUES ($1, $2, $3, '2026-03-01T12:00:00Z', 'POSTING', $4, 'test')`,
    [id, ledgerId, operationId, seq],
  );
  return id;
}

const POSTING_SQL = `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy")
  VALUES ($1, $2, $3, $4, $5, $6, $6, 1, 'identity', '2026-03-01T12:00:00Z', 'DERIVED', 'test')`;

async function insertPosting(w: World, entryId: string, accountId: string, amount: string, opts: { ledgerId?: string; currencyId?: string } = {}): Promise<string> {
  const id = newId();
  await db.query(POSTING_SQL, [id, opts.ledgerId ?? w.ledgerId, entryId, accountId, opts.currencyId ?? w.currencyId, amount]);
  return id;
}

async function insertLot(w: World, postingId: string, accountId: string, ledgerId = w.ledgerId): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO lot (id, "ledgerId", "accountId", "currencyId", "acquiredAt", "qtyInitial", "qtyRemaining", "unitCostFunctional", "costRemainingFunctional", "sourcePostingId", "createdBy")
     VALUES ($1, $2, $3, $4, '2026-03-01T12:00:00Z', 1, 1, 1, 1, $5, 'test')`,
    [id, ledgerId, accountId, w.currencyId, postingId],
  );
  return id;
}

describe("journal, lots, assertions and audit schema", () => {
  it("round-trips numeric(38,18) amounts as identical decimal text", async () => {
    const w = await newWorld();
    const entryId = await insertEntry(w.ledgerId, await insertOperation(w.ledgerId));
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      for (const [accountId, amount] of [[w.accountA, TINY], [w.accountB, `-${TINY}`]] as const) {
        await c.query(POSTING_SQL, [newId(), w.ledgerId, entryId, accountId, w.currencyId, amount]);
      }
      await c.query("COMMIT");
    });
    const rows = (await db.query(`SELECT amount::text AS amount, "functionalAmount"::text AS f, rate::text AS rate FROM posting WHERE "entryId" = $1 ORDER BY amount DESC`, [entryId])).rows;
    expect(rows.map((r) => r.amount)).toEqual([TINY, `-${TINY}`]);
    expect(rows.map((r) => r.f)).toEqual([TINY, `-${TINY}`]);
    expect(rows[0].rate).toBe("1.000000000000000000");

    const w2 = await newWorld();
    const entry2 = await insertEntry(w2.ledgerId, await insertOperation(w2.ledgerId));
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      const positive = HUGE_NEGATIVE.slice(1);
      await c.query(POSTING_SQL, [newId(), w2.ledgerId, entry2, w2.accountA, w2.currencyId, positive]);
      await c.query(POSTING_SQL, [newId(), w2.ledgerId, entry2, w2.accountB, w2.currencyId, HUGE_NEGATIVE]);
      await c.query("COMMIT");
    });
    const big = (await db.query(`SELECT amount::text AS amount FROM posting WHERE "entryId" = $1 ORDER BY amount`, [entry2])).rows;
    expect(big.map((r) => r.amount)).toEqual([HUGE_NEGATIVE, HUGE_NEGATIVE.slice(1)]);
  });

  it("rejects a posting that points at an entry of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const entryOfB = await insertEntry(b.ledgerId, await insertOperation(b.ledgerId));
    await expectSqlError(insertPosting(a, entryOfB, a.accountA, "1"), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a posting that points at an account of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const entryOfA = await insertEntry(a.ledgerId, await insertOperation(a.ledgerId));
    await expectSqlError(insertPosting(a, entryOfA, b.accountA, "1"), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a posting in a currency custom to another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const customOfB = newId();
    await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, 'XB1', 'x', 'FIAT', 2, 'test')`, [customOfB, b.ledgerId]);
    const entryOfA = await insertEntry(a.ledgerId, await insertOperation(a.ledgerId));
    await expectSqlError(insertPosting(a, entryOfA, a.accountA, "1", { currencyId: customOfB }), SQLSTATE.foreignKeyViolation);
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
    const entryOfA = await insertEntry(a.ledgerId, await insertOperation(a.ledgerId));
    await expectSqlError(
      db.query(
        `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateId", "rateEffectiveAt", "rateOrigin", "createdBy")
         VALUES ($1, $2, $3, $4, $5, 1, 1, 1, 'table', $6, now(), 'TABLE', 'test')`,
        [newId(), a.ledgerId, entryOfA, a.accountA, a.currencyId, rateOfB],
      ),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it("rejects a lot whose account belongs to another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const entryOfA = await insertEntry(a.ledgerId, await insertOperation(a.ledgerId));
    const postingOfA = await insertPosting(a, entryOfA, a.accountA, "1");
    await expectSqlError(insertLot(a, postingOfA, b.accountA), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a lot consumption that references a lot of another ledger", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const entryOfA = await insertEntry(a.ledgerId, await insertOperation(a.ledgerId));
    const postingOfA = await insertPosting(a, entryOfA, a.accountA, "1");
    const entryOfB = await insertEntry(b.ledgerId, await insertOperation(b.ledgerId));
    const postingOfB = await insertPosting(b, entryOfB, b.accountA, "1");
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
    await insertEntry(a.ledgerId, await insertOperation(a.ledgerId), 9001);
    await expectSqlError(insertEntry(a.ledgerId, await insertOperation(a.ledgerId), 9001), SQLSTATE.uniqueViolation);
    await expect(insertEntry(b.ledgerId, await insertOperation(b.ledgerId), 9001)).resolves.toBeTypeOf("string");
  });

  it("stamps the entry with the creating transaction id and the operation with the database clock", async () => {
    const w = await newWorld();
    const operationId = await insertOperation(w.ledgerId);
    const entryId = await insertEntry(w.ledgerId, operationId);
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
