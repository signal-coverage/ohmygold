import { beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { SQLSTATE, expectSqlError, newId, migratedDatabase } from "./testing/database";
import { type World, worldBuilders } from "./testing/world";

const db = migratedDatabase();
const { newWorld, insertPostedEntry, insertLot } = worldBuilders(db);

const APP_ROLE = "ohmygold_app";

/** Ledger-scoped tables and the column that holds their ledger. */
const SCOPED: ReadonlyArray<readonly [table: string, column: string]> = [
  ["ledger", "id"],
  ["ledger_member", `"ledgerId"`],
  ["account", `"ledgerId"`],
  ["exchange_rate", `"ledgerId"`],
  ["operation", `"ledgerId"`],
  ["journal_entry", `"ledgerId"`],
  ["posting", `"ledgerId"`],
  ["lot", `"ledgerId"`],
  ["lot_consumption", `"ledgerId"`],
  ["balance_assertion", `"ledgerId"`],
  ["audit_log", `"ledgerId"`],
  ["import_record", `"resultingLedgerId"`],
  ["category", `"ledgerId"`],
  ["movement_category", `"ledgerId"`],
];

interface Tenant extends World {
  userId: string;
  customCurrencyId: string;
  operationId: string;
}

async function seedTenant(): Promise<Tenant> {
  const w = await newWorld();
  const userId = `user_${newId().slice(0, 8)}`;
  const { postingIds, entryId } = await insertPostedEntry(w);
  const lotId = await insertLot(w, postingIds[0], w.accountA);
  const operationId = (await db.query(`SELECT "operationId" FROM journal_entry WHERE id = $1`, [entryId])).rows[0].operationId as string;
  const customCurrencyId = newId();
  await db.query(`INSERT INTO currency (id, "ledgerId", code, name, kind, scale, "createdBy") VALUES ($1, $2, $3, 'Custom', 'FIAT', 2, 'test')`, [
    customCurrencyId,
    w.ledgerId,
    `X${customCurrencyId.slice(0, 7)}`,
  ]);
  await db.query(`INSERT INTO ledger_member (id, "ledgerId", "userId", "createdBy") VALUES ($1, $2, $3, 'test')`, [newId(), w.ledgerId, userId]);
  await db.query(`INSERT INTO lot_consumption (id, "ledgerId", "lotId", "postingId", qty, "costFunctional", "createdBy") VALUES ($1, $2, $3, $4, 1, 1, 'test')`, [
    newId(),
    w.ledgerId,
    lotId,
    postingIds[0],
  ]);
  await db.query(`INSERT INTO balance_assertion (id, "ledgerId", "accountId", "asOf", "nativeAmount", "createdBy") VALUES ($1, $2, $3, now(), 1, 'test')`, [newId(), w.ledgerId, w.accountA]);
  await db.query(`INSERT INTO audit_log (id, "ledgerId", "actorId", action, "entityType", "entityId", seq, "prevHash", hash) VALUES ($1, $2, 'u', 'CREATE', 'Operation', 'x', 1, $3, $4)`, [
    newId(),
    w.ledgerId,
    "0".repeat(64),
    "a".repeat(64),
  ]);
  const otherCurrency = newId();
  await db.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, $2, 'o', 'FIAT', 2, 'test')`, [otherCurrency, `O${otherCurrency.slice(0, 7)}`]);
  await db.query(
    `INSERT INTO exchange_rate (id, "ledgerId", "baseCurrencyId", "quoteCurrencyId", rate, "effectiveAt", source, "sourceType", "createdBy") VALUES ($1, $2, $3, $4, 2, now(), 's', 'MANUAL', 'test')`,
    [newId(), w.ledgerId, w.currencyId, otherCurrency],
  );
  await db.query(`INSERT INTO import_record (id, "exportCode", "fileHash", "resultingLedgerId", "createdBy") VALUES ($1, 'EXP', $2, $3, 'test')`, [newId(), "f".repeat(64), w.ledgerId]);
  const categoryId = newId();
  await db.query(`INSERT INTO category (id, "ledgerId", type, name, icon, colour, "createdBy") VALUES ($1, $2, 'EXPENSE', 'Comida', 'food', 'orange', 'test')`, [categoryId, w.ledgerId]);
  await db.query(`INSERT INTO movement_category ("operationId", "ledgerId", "categoryId", "createdBy") VALUES ($1, $2, $3, 'test')`, [operationId, w.ledgerId, categoryId]);
  return { ...w, userId, customCurrencyId, operationId };
}

let tenantA: Tenant;
let tenantB: Tenant;

beforeAll(async () => {
  // beforeAll hooks run in registration order: the database hook from migratedDatabase() runs first.
  tenantA = await seedTenant();
  tenantB = await seedTenant();
});

/**
 * Runs `fn` inside a transaction as the application role with the given session scope, then rolls back.
 * SET LOCAL ROLE (never a session-level SET ROLE) keeps the embedded test server healthy.
 */
async function asApp<T>(scope: { ledgerId?: string; userId?: string }, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  return db.withClient(async (c) => {
    await c.query("BEGIN");
    try {
      await c.query(`SET LOCAL ROLE ${APP_ROLE}`);
      if (scope.ledgerId) await c.query(`SELECT set_config('app.ledger_id', $1, true)`, [scope.ledgerId]);
      if (scope.userId) await c.query(`SELECT set_config('app.user_id', $1, true)`, [scope.userId]);
      return await fn(c);
    } finally {
      await c.query("ROLLBACK").catch(() => undefined);
    }
  });
}

const count = async (c: pg.Client, sql: string, values: unknown[] = []): Promise<number> => (await c.query(`SELECT count(*)::int AS n FROM ${sql}`, values)).rows[0].n;

describe("application role", () => {
  it("is a least-privilege role: no login, no superuser, no BYPASSRLS, owns nothing", async () => {
    const role = (await db.query(`SELECT rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = $1`, [APP_ROLE])).rows[0];
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rolcanlogin: false, rolcreaterole: false, rolcreatedb: false });
    const owned = await db.query(`SELECT count(*)::int AS n FROM pg_tables WHERE tableowner = $1`, [APP_ROLE]);
    expect(owned.rows[0].n).toBe(0);
  });

  it.each(["posting", "account", "lot", "operation"])("cannot DELETE from, TRUNCATE or DROP %s", async (table) => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      for (const statement of [`DELETE FROM ${table}`, `TRUNCATE ${table}`, `DROP TABLE ${table}`]) {
        await c.query("SAVEPOINT s");
        await expectSqlError(c.query(statement), SQLSTATE.insufficientPrivilege);
        await c.query("ROLLBACK TO s");
      }
    });
  });

  it("cannot disable triggers or alter the schema", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`ALTER TABLE posting DISABLE TRIGGER ALL`), SQLSTATE.insufficientPrivilege);
    });
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`ALTER TABLE account DISABLE ROW LEVEL SECURITY`), SQLSTATE.insufficientPrivilege);
    });
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`CREATE TABLE sneaky (id int)`), SQLSTATE.insufficientPrivilege);
    });
  });

  it("cannot UPDATE an append-only table, even for its own ledger", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`UPDATE posting SET amount = amount`), SQLSTATE.insufficientPrivilege);
    });
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`UPDATE operation SET description = 'x'`), SQLSTATE.insufficientPrivilege);
    });
  });

  it("can only UPDATE the granted columns of a mutable table", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(c.query(`UPDATE ledger SET "functionalCurrencyId" = "functionalCurrencyId"`), SQLSTATE.insufficientPrivilege);
    });
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      const updated = await c.query(`UPDATE ledger SET name = 'Renamed'`);
      expect(updated.rowCount).toBe(1);
    });
  });

  it("can rename, restyle and delete a category, and relabel a movement, but not move either elsewhere", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      expect((await c.query(`UPDATE category SET name = 'Super', icon = 'house', colour = 'teal', status = 'DELETED'`)).rowCount).toBe(1);
      expect((await c.query(`UPDATE movement_category SET "categoryId" = "categoryId"`)).rowCount).toBe(1);
    });
    for (const statement of [
      `UPDATE category SET type = 'INCOME'`,
      `UPDATE movement_category SET "operationId" = "operationId"`,
      `DELETE FROM category`,
      `DELETE FROM movement_category`,
    ]) {
      await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
        await expectSqlError(c.query(statement), SQLSTATE.insufficientPrivilege);
      });
    }
  });

  it("can read the Prisma contract signature but not write it", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expect(c.query(`SELECT * FROM prisma.signatures`)).resolves.toBeDefined();
      await expectSqlError(c.query(`DELETE FROM prisma.signatures`), SQLSTATE.insufficientPrivilege);
    });
  });
});

describe("row-level security", () => {
  it.each(SCOPED.map(([table]) => table))("%s shows nothing without app.ledger_id", async (table) => {
    await asApp({}, async (c) => {
      expect(await count(c, table)).toBe(0);
    });
  });

  it.each(SCOPED)("%s shows only the current ledger's rows", async (table, column) => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      expect(await count(c, `${table} WHERE ${column} = $1`, [tenantA.ledgerId]), "own rows visible").toBeGreaterThan(0);
      expect(await count(c, `${table} WHERE ${column} <> $1`, [tenantA.ledgerId]), "foreign rows hidden").toBe(0);
    });
  });

  it("rejects inserting a row for another ledger", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await expectSqlError(
        c.query(
          `INSERT INTO account (id, "ledgerId", kind, name, subtype, "openedAt", "createdBy") VALUES ($1, $2, 'EXPENSE', 'Smuggled', 'CUSTOM', '2026-01-01', 'test')`,
          [newId(), tenantB.ledgerId],
        ),
        SQLSTATE.insufficientPrivilege,
      );
    });
  });

  it("neither updates nor deletes another ledger's rows (they are invisible)", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      const result = await c.query(`UPDATE account SET name = 'Hijacked' WHERE "ledgerId" = $1`, [tenantB.ledgerId]);
      expect(result.rowCount).toBe(0);
    });
    const untouched = await db.query(`SELECT count(*)::int AS n FROM account WHERE "ledgerId" = $1 AND name = 'Hijacked'`, [tenantB.ledgerId]);
    expect(untouched.rows[0].n).toBe(0);
  });

  it("shows the system currency catalog and the ledger's own currencies, never another ledger's", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      expect(await count(c, `currency WHERE "ledgerId" IS NULL`)).toBeGreaterThan(0);
      expect(await count(c, `currency WHERE id = $1`, [tenantA.customCurrencyId])).toBe(1);
      expect(await count(c, `currency WHERE id = $1`, [tenantB.customCurrencyId])).toBe(0);
    });
    await asApp({}, async (c) => {
      expect(await count(c, `currency WHERE "ledgerId" IS NULL`), "the system catalog is global").toBeGreaterThan(0);
      expect(await count(c, `currency WHERE "ledgerId" IS NOT NULL`)).toBe(0);
    });
  });

  it("lets a user discover their own memberships and ledgers before a ledger is chosen", async () => {
    await asApp({ userId: tenantA.userId }, async (c) => {
      expect(await count(c, `ledger_member`)).toBe(1);
      expect(await count(c, `ledger_member WHERE "userId" = $1`, [tenantA.userId])).toBe(1);
      expect(await count(c, `ledger`)).toBe(1);
      expect(await count(c, `ledger WHERE id = $1`, [tenantA.ledgerId])).toBe(1);
      expect(await count(c, `account`), "discovery does not expose a ledger's content").toBe(0);
    });
  });

  it("lets a user find the imports behind their own ledgers from any scope, and nobody else's", async () => {
    await asApp({ ledgerId: newId(), userId: tenantA.userId }, async (c) => {
      expect(await count(c, `import_record WHERE "resultingLedgerId" = $1`, [tenantA.ledgerId])).toBe(1);
      expect(await count(c, `import_record WHERE "resultingLedgerId" <> $1`, [tenantA.ledgerId])).toBe(0);
    });
    await asApp({ ledgerId: newId(), userId: "stranger" }, async (c) => {
      expect(await count(c, `import_record`)).toBe(0);
    });
    await asApp({ ledgerId: tenantA.ledgerId, userId: tenantB.userId }, async (c) => {
      await expectSqlError(
        c.query(`INSERT INTO import_record (id, "exportCode", "fileHash", "resultingLedgerId", "createdBy") VALUES ($1, 'EXP', 'x', $2, 'test')`, [newId(), tenantB.ledgerId]),
        SQLSTATE.insufficientPrivilege,
      );
    });
  });
});

describe("the application role can run the real write path", () => {
  /** Inserts an operation, an entry and one posting per amount (alternating accounts A and B), as the app role. */
  async function writeEntry(c: pg.Client, amounts: string[]): Promise<void> {
    const operationId = newId();
    const entryId = newId();
    await c.query(
      `INSERT INTO operation (id, "ledgerId", type, "effectiveAt", "effectiveDate", description, payload, "ruleVersion", "idempotencyKey", "createdBy")
       VALUES ($1::uuid, $2, 'EXPENSE', '2026-03-01T12:00:00Z', '2026-03-01', 'as app', '{}'::jsonb, 1, $1::text, 'app')`,
      [operationId, tenantA.ledgerId],
    );
    const seq = (await c.query(`UPDATE ledger SET "lastSeq" = "lastSeq" + 1 WHERE id = $1 RETURNING "lastSeq"::int AS seq`, [tenantA.ledgerId])).rows[0].seq as number;
    await c.query(
      `INSERT INTO journal_entry (id, "ledgerId", "operationId", "effectiveAt", kind, seq, "createdBy") VALUES ($1, $2, $3, '2026-03-01T12:00:00Z', 'POSTING', $4, 'app')`,
      [entryId, tenantA.ledgerId, operationId, seq],
    );
    for (const [index, amount] of amounts.entries()) {
      await c.query(
        `INSERT INTO posting (id, "ledgerId", "entryId", "accountId", "currencyId", amount, "functionalAmount", rate, "rateSource", "rateEffectiveAt", "rateOrigin", "createdBy", position)
         VALUES ($1, $2, $3, $4, $5, $6, $6, 1, 'identity', '2026-03-01T12:00:00Z', 'DERIVED', 'app', (SELECT count(*) FROM posting p0 WHERE p0."entryId" = $3))`,
        [newId(), tenantA.ledgerId, entryId, index % 2 === 0 ? tenantA.accountA : tenantA.accountB, tenantA.currencyId, amount],
      );
    }
  }

  it("writes a balanced entry through every trigger", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await writeEntry(c, ["5", "-5"]);
      await expect(c.query("SET CONSTRAINTS ALL IMMEDIATE")).resolves.toBeDefined();
    });
  });

  it("still rejects an unbalanced entry", async () => {
    await asApp({ ledgerId: tenantA.ledgerId }, async (c) => {
      await writeEntry(c, ["5", "-4"]);
      await expectSqlError(c.query("SET CONSTRAINTS ALL IMMEDIATE"), SQLSTATE.checkViolation);
    });
  });
});
