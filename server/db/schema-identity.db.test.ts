import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";

const db = migratedDatabase();

async function insertCurrency(opts: { ledgerId?: string | null; code?: string; scale?: number } = {}): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, $3, $3, 'FIAT', $4, 'test')`,
    [id, opts.ledgerId ?? null, opts.code ?? `C${id.slice(0, 6)}`, opts.scale ?? 2],
  );
  return id;
}

/** The id of a seeded system currency. */
async function systemCurrencyId(code: string): Promise<string> {
  return (await db.query(`SELECT id FROM currency WHERE "ledgerId" IS NULL AND code = $1`, [code])).rows[0].id as string;
}

async function insertLedger(functionalCurrencyId: string): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO ledger (id, name, "functionalCurrencyId", timezone, "createdBy") VALUES ($1, 'Test', $2, 'America/Argentina/Buenos_Aires', 'test')`,
    [id, functionalCurrencyId],
  );
  return id;
}

async function insertAccount(
  ledgerId: string,
  opts: { kind?: string; currencyId?: string | null; parentId?: string | null; status?: string } = {},
): Promise<string> {
  const id = newId();
  await db.query(
    `INSERT INTO account (id, "ledgerId", kind, name, "parentId", "currencyId", subtype, status, "openedAt", "createdBy")
     VALUES ($1, $2, $3, 'Account', $4, $5, 'CUSTOM', $6, '2026-01-01', 'test')`,
    [id, ledgerId, opts.kind ?? "EXPENSE", opts.parentId ?? null, opts.currencyId ?? null, opts.status ?? "OPEN"],
  );
  return id;
}

describe("identity, catalog and chart of accounts", () => {
  it("accepts a coherent ledger with members, currencies, rates and accounts", async () => {
    const usd = await systemCurrencyId("USD");
    const ars = await systemCurrencyId("ARS");
    const ledgerId = await insertLedger(usd);
    await db.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", "displayCurrencyId", "createdBy") VALUES ($1, $2, 'user_1', $3, 'test')`, [newId(), ledgerId, ars]);
    const parent = await insertAccount(ledgerId, { kind: "ASSET", currencyId: usd });
    await insertAccount(ledgerId, { kind: "ASSET", currencyId: ars, parentId: parent });
    await insertAccount(ledgerId, { kind: "INCOME" });
    const custom = await insertCurrency({ ledgerId, code: "GOLD1" });
    await insertAccount(ledgerId, { kind: "ASSET", currencyId: custom });
    await db.query(
      `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy")
       VALUES ($1, $2, $3, $4, '1234.567890123456789012', now(), 'manual', 'MANUAL', 'test')`,
      [newId(), ledgerId, usd, ars],
    );
    const stored = await db.query(`SELECT rate::text AS rate FROM exchange_rate WHERE "ledgerId" = $1`, [ledgerId]);
    expect(stored.rows[0].rate).toBe("1234.567890123456789012");
  });

  it("rejects an account whose parent belongs to another ledger", async () => {
    const usd = await insertCurrency();
    const ledgerA = await insertLedger(usd);
    const ledgerB = await insertLedger(usd);
    const foreignParent = await insertAccount(ledgerB);
    await expectSqlError(insertAccount(ledgerA, { parentId: foreignParent }), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a currency that is custom to another ledger, but accepts the system catalog", async () => {
    const usd = await insertCurrency();
    const ledgerA = await insertLedger(usd);
    const ledgerB = await insertLedger(usd);
    const customOfB = await insertCurrency({ ledgerId: ledgerB });
    await expectSqlError(insertAccount(ledgerA, { kind: "ASSET", currencyId: customOfB }), SQLSTATE.foreignKeyViolation);
    await expect(insertAccount(ledgerA, { kind: "ASSET", currencyId: usd })).resolves.toBeTypeOf("string");
  });

  it("rejects foreign-ledger currencies on members, rates and the functional currency", async () => {
    const usd = await insertCurrency();
    const ledgerA = await insertLedger(usd);
    const ledgerB = await insertLedger(usd);
    const customOfB = await insertCurrency({ ledgerId: ledgerB });
    await expectSqlError(
      db.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", "displayCurrencyId", "createdBy") VALUES ($1, $2, 'u', $3, 'test')`, [newId(), ledgerA, customOfB]),
      SQLSTATE.foreignKeyViolation,
    );
    await expectSqlError(
      db.query(
        `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy")
         VALUES ($1, $2, $3, $4, 2, now(), 's', 'MANUAL', 'test')`,
        [newId(), ledgerA, usd, customOfB],
      ),
      SQLSTATE.foreignKeyViolation,
    );
    await expectSqlError(insertLedger(customOfB), SQLSTATE.foreignKeyViolation);
  });

  it("rejects a rate that supersedes a rate of another ledger", async () => {
    const usd = await insertCurrency();
    const ars = await insertCurrency();
    const ledgerA = await insertLedger(usd);
    const ledgerB = await insertLedger(usd);
    const rateOfB = newId();
    const insertRate = (id: string, ledger: string, supersedes: string | null) =>
      db.query(
        `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "supersedesId", "createdBy")
         VALUES ($1, $2, $3, $4, 2, now(), 's', 'MANUAL', $5, 'test')`,
        [id, ledger, usd, ars, supersedes],
      );
    await insertRate(rateOfB, ledgerB, null);
    await expectSqlError(insertRate(newId(), ledgerA, rateOfB), SQLSTATE.foreignKeyViolation);
  });

  it("rejects non-positive rates and a pair of identical currencies", async () => {
    const usd = await insertCurrency();
    const ars = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    const insertRate = (base: string, quote: string, rate: string) =>
      db.query(
        `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy")
         VALUES ($1, $2, $3, $4, $5, now(), 's', 'MANUAL', 'test')`,
        [newId(), ledgerId, base, quote, rate],
      );
    await expectSqlError(insertRate(usd, ars, "0"), SQLSTATE.checkViolation);
    await expectSqlError(insertRate(usd, ars, "-1"), SQLSTATE.checkViolation);
    await expectSqlError(insertRate(usd, usd, "1"), SQLSTATE.checkViolation);
  });

  it("restricts deleting a referenced currency, ledger or account", async () => {
    const usd = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    const custom = await insertCurrency({ ledgerId, code: "CUSTOM1" });
    const parent = await insertAccount(ledgerId, { kind: "ASSET", currencyId: custom });
    await insertAccount(ledgerId, { parentId: parent });
    await expectSqlError(db.query(`DELETE FROM currency WHERE id = $1`, [custom]), SQLSTATE.restrictViolation, SQLSTATE.foreignKeyViolation);
    await expectSqlError(db.query(`DELETE FROM ledger WHERE id = $1`, [ledgerId]), SQLSTATE.restrictViolation, SQLSTATE.foreignKeyViolation);
    await expectSqlError(db.query(`DELETE FROM account WHERE id = $1`, [parent]), SQLSTATE.restrictViolation, SQLSTATE.foreignKeyViolation);
  });

  it("rejects unknown kinds, statuses and roles", async () => {
    const usd = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    await expectSqlError(insertAccount(ledgerId, { kind: "REVENUE" }), SQLSTATE.checkViolation);
    await expectSqlError(insertAccount(ledgerId, { status: "FROZEN" }), SQLSTATE.checkViolation);
    await expectSqlError(
      db.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", role, "createdBy") VALUES ($1, $2, 'u', 'ROOT', 'test')`, [newId(), ledgerId]),
      SQLSTATE.checkViolation,
    );
    await expectSqlError(
      db.query(`INSERT INTO ledger (id, name, "functionalCurrencyId", timezone, status, "createdBy") VALUES ($1, 'x', $2, 'UTC', 'DELETED', 'test')`, [newId(), usd]),
      SQLSTATE.checkViolation,
    );
  });

  it("requires a currency on ASSET and LIABILITY accounts only", async () => {
    const usd = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    await expectSqlError(insertAccount(ledgerId, { kind: "ASSET" }), SQLSTATE.checkViolation);
    await expectSqlError(insertAccount(ledgerId, { kind: "LIABILITY" }), SQLSTATE.checkViolation);
    await expect(insertAccount(ledgerId, { kind: "INCOME" })).resolves.toBeTypeOf("string");
    await expect(insertAccount(ledgerId, { kind: "EQUITY" })).resolves.toBeTypeOf("string");
  });

  it("rejects an account that is its own parent and a currency scale outside 0..18", async () => {
    const usd = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    const id = newId();
    await expectSqlError(
      db.query(
        `INSERT INTO account (id, "ledgerId", kind, name, "parentId", subtype, "openedAt", "createdBy") VALUES ($1, $2, 'EXPENSE', 'x', $1, 'CUSTOM', '2026-01-01', 'test')`,
        [id, ledgerId],
      ),
      SQLSTATE.foreignKeyViolation,
      SQLSTATE.checkViolation,
    );
    await expectSqlError(insertCurrency({ scale: 19 }), SQLSTATE.checkViolation);
    await expectSqlError(insertCurrency({ scale: -1 }), SQLSTATE.checkViolation);
  });

  it("keeps currency codes unique within the system catalog and within a ledger", async () => {
    const usd = await insertCurrency({ code: "UNQ" });
    await expectSqlError(insertCurrency({ code: "UNQ" }), SQLSTATE.uniqueViolation);
    const ledgerId = await insertLedger(usd);
    await insertCurrency({ ledgerId, code: "MINE" });
    await expectSqlError(insertCurrency({ ledgerId, code: "MINE" }), SQLSTATE.uniqueViolation);
  });

  it("allows a user to join a ledger only once", async () => {
    const usd = await insertCurrency();
    const ledgerId = await insertLedger(usd);
    const join = () => db.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", "createdBy") VALUES ($1, $2, 'user_x', 'test')`, [newId(), ledgerId]);
    await join();
    await expectSqlError(join(), SQLSTATE.uniqueViolation);
  });
});
