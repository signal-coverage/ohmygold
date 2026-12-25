import { describe, expect, it } from "vitest";
import type pg from "pg";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { inNewEntry } = worldBuilders(db);


interface FxWorld {
  ledgerId: string;
  usd: string;
  ars: string;
  usdAsset: string;
  arsAsset: string;
  expense: string;
}

async function insertCurrency(code: string, scale: number): Promise<string> {
  const id = newId();
  await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, $2, 'FIAT', $3, 'test')`, [id, `${code}${id.slice(0, 5)}`, scale]);
  return id;
}

async function insertAccount(ledgerId: string, kind: string, currencyId: string | null): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO account (id, "ledgerId", kind, name, "currencyId", subtype, "openedAt", "createdBy") VALUES ($1, $2, $3, 'Account', $4, 'CUSTOM', '2026-01-01', 'test')`,
    [id, ledgerId, kind, currencyId],
  );
  return id;
}

/** Functional currency USD (2 decimals), a foreign ARS (2 decimals), one asset account in each plus an expense. */
async function fxWorld(): Promise<FxWorld> {
  const usd = await insertCurrency("USD", 2);
  const ars = await insertCurrency("ARS", 2);
  const ledgerId = newId();
  await db.query(`INSERT INTO ledger (id, name, "functionalCurrencyId", "createdBy") VALUES ($1, 'Fx', $2, 'test')`, [ledgerId, usd]);
  return {
    ledgerId,
    usd,
    ars,
    usdAsset: await insertAccount(ledgerId, "ASSET", usd),
    arsAsset: await insertAccount(ledgerId, "ASSET", ars),
    expense: await insertAccount(ledgerId, "EXPENSE", null),
  };
}

interface PostingValues {
  accountId: string;
  currencyId: string;
  amount: string;
  functionalAmount: string;
  rate: string;
}

const insertPosting = (c: pg.Client, ledgerId: string, entryId: string, v: PostingValues) =>
  c.query(
    `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy", position)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'test', '2026-03-01T12:00:00Z', 'USER_OVERRIDE', 'test', (SELECT count(*) FROM posting p0 WHERE p0."entryId" = $3))`,
    [newId(), ledgerId, entryId, v.accountId, v.currencyId, v.amount, v.functionalAmount, v.rate],
  );

/** The ARS leg: 1200.00 ARS at 0.001 USD per ARS is 1.20 USD. */
const arsLeg = (w: FxWorld, overrides: Partial<PostingValues> = {}): PostingValues => ({
  accountId: w.arsAsset,
  currencyId: w.ars,
  amount: "1200.00",
  functionalAmount: "1.20",
  rate: "0.001",
  ...overrides,
});

/** The ARS counter leg of `arsLeg`, on the expense account, so the entry balances in ARS. */
const arsCounter = (w: FxWorld, amount = "1200.00"): PostingValues =>
  arsLeg(w, { accountId: w.expense, amount: `-${amount}`, functionalAmount: "-1.20" });

/** A functional-currency counter leg of `functionalAmount` (negative = credit). */
const usdLeg = (w: FxWorld, amount: string, overrides: Partial<PostingValues> = {}): PostingValues => ({
  accountId: w.usdAsset,
  currencyId: w.usd,
  amount,
  functionalAmount: amount,
  rate: "1",
  ...overrides,
});

async function postEntry(w: FxWorld, legs: PostingValues[]): Promise<void> {
  await inNewEntry(w, async (c, entryId) => {
    for (const leg of legs) await insertPosting(c, w.ledgerId, entryId, leg);
  });
}

describe("entry balance", () => {
  it("commits a balanced entry, including three legs", async () => {
    const w = await fxWorld();
    await postEntry(w, [arsLeg(w), arsCounter(w)]);
    await postEntry(w, [usdLeg(w, "1.00"), usdLeg(w, "0.50", { accountId: w.expense }), usdLeg(w, "-1.50")]);
  });

  /** A leg as the planners record it: valued at its own amount and rate 1. */
  const leg = (accountId: string, currencyId: string, amount: string): PostingValues => ({ accountId, currencyId, amount, functionalAmount: amount, rate: "1" });

  it("commits a conversion whose four postings net to zero in each currency", async () => {
    const w = await fxWorld();
    await postEntry(w, [leg(w.arsAsset, w.ars, "-25000"), leg(w.expense, w.ars, "25000"), leg(w.usdAsset, w.usd, "20"), leg(w.expense, w.usd, "-20")]);
  });

  it("rejects -100 ARS against +100 USD although the functional amounts sum to zero", async () => {
    const w = await fxWorld();
    const failure = postEntry(w, [leg(w.arsAsset, w.ars, "-100"), leg(w.usdAsset, w.usd, "100")]);
    await expect(failure).rejects.toMatchObject({ code: SQLSTATE.checkViolation, message: expect.stringContaining("is unbalanced") as string });
  });

  it("rejects ARS that nets to zero beside a lone USD posting", async () => {
    const w = await fxWorld();
    const failure = postEntry(w, [leg(w.arsAsset, w.ars, "-25000"), leg(w.expense, w.ars, "25000"), leg(w.usdAsset, w.usd, "20")]);
    await expectSqlError(failure, SQLSTATE.checkViolation);
  });

  it("keeps the smallest ETH and BTC units of a conversion digit for digit", async () => {
    const w = await fxWorld();
    const eth = await insertCurrency("ETH", 18);
    const btc = await insertCurrency("BTC", 8);
    const ethAsset = await insertAccount(w.ledgerId, "ASSET", eth);
    const btcAsset = await insertAccount(w.ledgerId, "ASSET", btc);
    let entry = "";
    await inNewEntry(w, async (c, entryId) => {
      entry = entryId;
      for (const values of [
        leg(ethAsset, eth, "-0.000000000000000001"),
        leg(w.expense, eth, "0.000000000000000001"),
        leg(btcAsset, btc, "0.00000001"),
        leg(w.expense, btc, "-0.00000001"),
      ]) {
        await insertPosting(c, w.ledgerId, entryId, values);
      }
    });
    const rows = (await db.query(`SELECT amount::text AS amount FROM posting WHERE "entryId" = $1 ORDER BY position`, [entry])).rows;
    expect(rows.map((r) => r.amount)).toEqual(["-0.000000000000000001", "0.000000000000000001", "0.000000010000000000", "-0.000000010000000000"]);
  });

  it("accepts every statement of an unbalanced entry but rejects the COMMIT", async () => {
    const w = await fxWorld();
    let statementsAccepted = false;
    const failure = inNewEntry(w, async (c, entryId) => {
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "5.00"));
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "-4.99", { accountId: w.expense }));
      statementsAccepted = true;
    });
    await expectSqlError(failure, SQLSTATE.checkViolation);
    expect(statementsAccepted, "the check must be deferred to COMMIT").toBe(true);
  });

  it("rejects a single posting entry", async () => {
    const w = await fxWorld();
    await expectSqlError(postEntry(w, [usdLeg(w, "1.00")]), SQLSTATE.checkViolation);
  });
});

describe("entry sealing", () => {
  it("rejects postings added to an entry created in an earlier transaction", async () => {
    const w = await fxWorld();
    let sealedEntry = "";
    await inNewEntry(w, async (c, entryId) => {
      sealedEntry = entryId;
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "1.00"));
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "-1.00", { accountId: w.expense }));
    });
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      await expectSqlError(insertPosting(c, w.ledgerId, sealedEntry, usdLeg(w, "2.00")), SQLSTATE.checkViolation);
      await c.query("ROLLBACK");
    });
    const count = await db.query(`SELECT count(*)::int AS n FROM posting WHERE "entryId" = $1`, [sealedEntry]);
    expect(count.rows[0].n).toBe(2);
  });

  it("rejects a balanced pair added to a sealed entry too", async () => {
    const w = await fxWorld();
    let sealedEntry = "";
    await inNewEntry(w, async (c, entryId) => {
      sealedEntry = entryId;
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "1.00"));
      await insertPosting(c, w.ledgerId, entryId, usdLeg(w, "-1.00", { accountId: w.expense }));
    });
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      await expectSqlError(insertPosting(c, w.ledgerId, sealedEntry, usdLeg(w, "3.00")), SQLSTATE.checkViolation);
      await c.query("ROLLBACK");
    });
  });
});

describe("posting currency and scale", () => {
  it("rejects a posting whose currency differs from its asset account", async () => {
    const w = await fxWorld();
    const wrong = arsLeg(w, { accountId: w.usdAsset });
    await expectSqlError(postEntry(w, [wrong, arsCounter(w)]), SQLSTATE.checkViolation);
  });

  it("lets income, expense and equity accounts take any currency", async () => {
    const w = await fxWorld();
    await postEntry(w, [arsLeg(w, { accountId: w.expense }), arsCounter(w)]);
  });

  it("rejects an amount with more decimals than the currency scale", async () => {
    const w = await fxWorld();
    await expectSqlError(postEntry(w, [arsLeg(w, { amount: "1200.005" }), arsCounter(w, "1200.005")]), SQLSTATE.checkViolation);
  });

  it("accepts trailing zeros beyond the scale because they carry no value", async () => {
    const w = await fxWorld();
    await postEntry(w, [arsLeg(w, { amount: "1200.0000" }), arsCounter(w)]);
  });

  /** A USDC (6 decimals) asset leg and its counter leg, valued at their own amount and rate 1. */
  async function usdcPair(w: FxWorld, amount: string): Promise<PostingValues[]> {
    const usdc = await insertCurrency("USDC", 6);
    const usdcAsset = await insertAccount(w.ledgerId, "ASSET", usdc);
    return [
      usdLeg(w, amount, { accountId: usdcAsset, currencyId: usdc }),
      usdLeg(w, `-${amount}`, { accountId: w.expense, currencyId: usdc }),
    ];
  }

  it("accepts 6 decimals of a currency in a ledger whose functional currency has 2", async () => {
    const w = await fxWorld();
    await postEntry(w, await usdcPair(w, "0.123456"));
  });

  it("rejects 7 decimals for a 6-decimal currency", async () => {
    const w = await fxWorld();
    await expectSqlError(postEntry(w, await usdcPair(w, "0.1234567")), SQLSTATE.checkViolation);
  });

  it("does not check the valuation: any rate and any functional amount", async () => {
    const w = await fxWorld();
    await postEntry(w, [
      usdLeg(w, "2.00", { functionalAmount: "0.001", rate: "0" }),
      usdLeg(w, "-2.00", { accountId: w.expense, functionalAmount: "-0.001", rate: "0" }),
    ]);
  });
});

describe("operation date and clock", () => {
  const insertAt = (ledgerId: string, effectiveAt: string, effectiveDate: string) =>
    db.query(
      `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "createdBy")
       VALUES ($1::uuid, $2, 'EXPENSE', $3, $4, 'test', '{}'::jsonb, 1, $1::text, 'test')`,
      [newId(), ledgerId, effectiveAt, effectiveDate],
    );

  it("takes effectiveDate straight from effectiveAt: an operation at 22:00 keeps that day", async () => {
    const w = await fxWorld();
    await expect(insertAt(w.ledgerId, "2026-03-01T22:00:00Z", "2026-03-01")).resolves.toBeDefined();
    await expectSqlError(insertAt(w.ledgerId, "2026-03-01T22:00:00Z", "2026-03-02"), SQLSTATE.checkViolation);
    await expectSqlError(insertAt(w.ledgerId, "2026-03-02T01:30:00Z", "2026-03-01"), SQLSTATE.checkViolation);
  });

  it("stamps recordedAt with the database clock whatever the client sends", async () => {
    const w = await fxWorld();
    const id = newId();
    await db.query(
      `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", "recordedAt", description, payload, "ruleVersion", "idempotencyKey", "createdBy")
       VALUES ($1::uuid, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', '2000-01-01T00:00:00Z', 'test', '{}'::jsonb, 1, $1::text, 'test')`,
      [id, w.ledgerId],
    );
    const row = (await db.query(`SELECT extract(epoch FROM now() - "recordedAt") AS age FROM operation WHERE id = $1`, [id])).rows[0];
    expect(Number(row.age)).toBeLessThan(120);
  });
});

describe("immutable identity columns", () => {
  it("freezes a ledger's functional currency but not its name", async () => {
    const w = await fxWorld();
    await expectSqlError(db.query(`UPDATE ledger SET "functionalCurrencyId" = $1 WHERE id = $2`, [w.ars, w.ledgerId]), SQLSTATE.checkViolation);
    await expect(db.query(`UPDATE ledger SET name = 'Renamed' WHERE id = $1`, [w.ledgerId])).resolves.toBeDefined();
  });

  it("freezes an account's currency and ledger but not its name or status", async () => {
    const w = await fxWorld();
    await expectSqlError(db.query(`UPDATE account SET "currencyId" = $1 WHERE id = $2`, [w.ars, w.usdAsset]), SQLSTATE.checkViolation);
    const other = await fxWorld();
    await expectSqlError(db.query(`UPDATE account SET "ledgerId" = $1 WHERE id = $2`, [other.ledgerId, w.usdAsset]), SQLSTATE.checkViolation, SQLSTATE.foreignKeyViolation);
    await expect(db.query(`UPDATE account SET name = 'Renamed', status = 'CLOSED' WHERE id = $1`, [w.usdAsset])).resolves.toBeDefined();
  });

  it("freezes a currency's scale once something references it, and before that allows it", async () => {
    const w = await fxWorld();
    const insertCustom = async (code: string) => {
      const id = newId();
      await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, $3, $3, 'FIAT', 2, 'test')`, [id, w.ledgerId, code]);
      return id;
    };
    const referenced = await insertCustom("REF");
    await insertAccount(w.ledgerId, "ASSET", referenced);
    await expectSqlError(db.query(`UPDATE currency SET scale = 4 WHERE id = $1`, [referenced]), SQLSTATE.checkViolation);
    const lonely = await insertCustom("LNL");
    await expect(db.query(`UPDATE currency SET scale = 4 WHERE id = $1`, [lonely])).resolves.toBeDefined();
  });

  it("treats system catalog currencies as read-only but custom ones as editable", async () => {
    const w = await fxWorld();
    await expectSqlError(db.query(`UPDATE currency SET name = 'Changed' WHERE id = $1`, [w.usd]), SQLSTATE.checkViolation);
    const unreferencedSystem = await insertCurrency("SYS", 2);
    await expectSqlError(db.query(`DELETE FROM currency WHERE id = $1`, [unreferencedSystem]), SQLSTATE.checkViolation);
    const custom = newId();
    await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, 'MYC', 'Mine', 'FIAT', 2, 'test')`, [custom, w.ledgerId]);
    await expect(db.query(`UPDATE currency SET name = 'Renamed' WHERE id = $1`, [custom])).resolves.toBeDefined();
    await expectSqlError(db.query(`UPDATE currency SET "ledgerId" = NULL WHERE id = $1`, [custom]), SQLSTATE.checkViolation);
  });
});
