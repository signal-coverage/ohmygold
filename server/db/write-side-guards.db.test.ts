import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, migratedDatabase, newId } from "./testing/database";
import { worldBuilders, type World } from "./testing/world";

const db = migratedDatabase();
const { newWorld, insertOperation, bumpSeq, insertEntry, inNewEntry, insertPostedEntry, insertLot } = worldBuilders(db);

async function insertSystemCurrency(): Promise<string> {
  const id = newId();
  await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'Sys', 'FIAT', 2, 'test')`, [id, `S${id.slice(0, 7)}`]);
  return id;
}

async function insertRate(ledgerId: string, base: string, quote: string, supersedesId: string | null = null): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "supersedesId", "createdBy")
     VALUES ($1, $2, $3, $4, 2, '2026-03-01T00:00:00Z', 'MANUAL', 'MANUAL', $5, 'test')`,
    [id, ledgerId, base, quote, supersedesId],
  );
  return id;
}

async function insertAccountWithParent(w: World, parentId: string | null): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO account (id, "ledgerId", kind, name, "parentId", "currencyId", subtype, "openedAt", "createdBy")
     VALUES ($1, $2, 'ASSET', 'Node', $3, $4, 'WALLET', '2026-01-01', 'test')`,
    [id, w.ledgerId, parentId, w.currencyId],
  );
  return id;
}

describe("entry seq allocation", () => {
  it("accepts an entry whose seq is the ledger counter after it moved", async () => {
    const w = await newWorld();
    const first = await insertPostedEntry(w);
    const second = await insertPostedEntry(w);
    const seqs = (await db.query(`SELECT seq::int AS seq FROM journal_entry WHERE id = ANY($1) ORDER BY seq`, [[first.entryId, second.entryId]])).rows;
    expect(seqs.map((r) => r.seq)).toEqual([1, 2]);
  });

  it("rejects an entry that skips ahead of the ledger counter", async () => {
    const w = await newWorld();
    await expectSqlError(insertEntry(w.ledgerId, await insertOperation(w.ledgerId), 5), SQLSTATE.checkViolation);
  });

  it("rejects an entry that does not move the counter first", async () => {
    const w = await newWorld();
    await insertPostedEntry(w);
    await expectSqlError(insertEntry(w.ledgerId, await insertOperation(w.ledgerId), 2), SQLSTATE.checkViolation);
  });

  it("lets the ledger counter move by exactly one", async () => {
    const w = await newWorld();
    await expectSqlError(db.query(`UPDATE ledger SET "lastSeq" = "lastSeq" + 2 WHERE id = $1`, [w.ledgerId]), SQLSTATE.checkViolation);
    await bumpSeq(w.ledgerId);
    await expectSqlError(db.query(`UPDATE ledger SET "lastSeq" = "lastSeq" - 1 WHERE id = $1`, [w.ledgerId]), SQLSTATE.checkViolation);
    await db.query(`UPDATE ledger SET name = 'Renamed' WHERE id = $1`, [w.ledgerId]);
  });
});

describe("entry shape", () => {
  it("rejects an entry without postings at commit", async () => {
    const w = await newWorld();
    await expectSqlError(
      inNewEntry(w, async () => undefined),
      SQLSTATE.checkViolation,
    );
  });
});

describe("account tree", () => {
  it("rejects a parent cycle", async () => {
    const w = await newWorld();
    const root = await insertAccountWithParent(w, null);
    const child = await insertAccountWithParent(w, root);
    const grandchild = await insertAccountWithParent(w, child);
    await expectSqlError(db.query(`UPDATE account SET "parentId" = $1 WHERE id = $2`, [child, root]), SQLSTATE.checkViolation);
    await expectSqlError(db.query(`UPDATE account SET "parentId" = $1 WHERE id = $2`, [grandchild, root]), SQLSTATE.checkViolation);
    await db.query(`UPDATE account SET "parentId" = $1 WHERE id = $2`, [root, grandchild]);
  });
});

describe("ledger timezone", () => {
  it("can change until the ledger has an operation, and is frozen afterwards", async () => {
    const w = await newWorld();
    await db.query(`UPDATE ledger SET timezone = 'America/Argentina/Buenos_Aires' WHERE id = $1`, [w.ledgerId]);
    await insertOperation(w.ledgerId);
    await expectSqlError(db.query(`UPDATE ledger SET timezone = 'UTC' WHERE id = $1`, [w.ledgerId]), SQLSTATE.checkViolation);
  });
});

describe("currency codes", () => {
  it("keeps a ledger currency from reusing a system code", async () => {
    const w = await newWorld();
    const systemCode = (await db.query(`SELECT code FROM currency WHERE id = $1`, [w.currencyId])).rows[0].code as string;
    await expectSqlError(
      db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, $3, 'Dup', 'FIAT', 2, 'test')`, [newId(), w.ledgerId, systemCode]),
      SQLSTATE.uniqueViolation,
    );
    await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, 'CUSTOM1', 'Own', 'FIAT', 2, 'test')`, [newId(), w.ledgerId]);
  });
});

describe("references never cross ledgers", () => {
  it("lot.sourcePostingId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const { postingIds } = await insertPostedEntry(a);
    await expectSqlError(insertLot(b, postingIds[0], b.accountA), SQLSTATE.foreignKeyViolation);
  });

  it("lot_consumption.postingId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const ofA = await insertPostedEntry(a);
    const ofB = await insertPostedEntry(b);
    const lot = await insertLot(b, ofB.postingIds[0], b.accountA);
    await expectSqlError(
      db.query(`INSERT INTO lot_consumption (id, "ledgerId", "lotId", "postingId", qty, "costFunctional", "createdBy") VALUES ($1, $2, $3, $4, 1, 1, 'test')`, [
        newId(),
        b.ledgerId,
        lot,
        ofA.postingIds[0],
      ]),
      SQLSTATE.foreignKeyViolation,
    );
  });

  it("journal_entry.operationId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const operationOfA = await insertOperation(a.ledgerId);
    await expectSqlError(insertEntry(b.ledgerId, operationOfA), SQLSTATE.foreignKeyViolation);
  });

  it("journal_entry.reversesEntryId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const original = await insertPostedEntry(a);
    await expectSqlError(insertPostedEntry(b, "1", { kind: "REVERSAL", reversesEntryId: original.entryId }), SQLSTATE.foreignKeyViolation);
  });

  it("exchange_rate.supersedesId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const base = await insertSystemCurrency();
    const quote = await insertSystemCurrency();
    const rateOfA = await insertRate(a.ledgerId, base, quote);
    await expectSqlError(insertRate(b.ledgerId, base, quote, rateOfA), SQLSTATE.foreignKeyViolation);
  });

  it("operation.supersedesOperationId", async () => {
    const a = await newWorld();
    const b = await newWorld();
    const operationOfA = await insertOperation(a.ledgerId);
    await expectSqlError(
      db.query(
        `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "supersedesOperationId", "createdBy")
         VALUES ($1, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'x', '{}'::jsonb, 1, $3, $4, 'test')`,
        [newId(), b.ledgerId, `key-${newId()}`, operationOfA],
      ),
      SQLSTATE.foreignKeyViolation,
    );
  });
});
