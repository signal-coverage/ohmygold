import { describe, expect, it } from "vitest";
import { SQLSTATE, expectSqlError, migratedDatabase, newId } from "./testing/database";
import { worldBuilders } from "./testing/world";
import { SYSTEM_CURRENCIES } from "@/server/application/system-currencies";

const db = migratedDatabase();
const { newWorld } = worldBuilders(db);

const CATALOG = [
  { code: "ARS", kind: "FIAT", scale: 2 },
  { code: "BRL", kind: "FIAT", scale: 2 },
  { code: "BTC", kind: "CRYPTO", scale: 8 },
  { code: "ETH", kind: "CRYPTO", scale: 18 },
  { code: "EUR", kind: "FIAT", scale: 2 },
  { code: "USD", kind: "FIAT", scale: 2 },
  { code: "USDC", kind: "CRYPTO", scale: 6 },
  { code: "USDT", kind: "CRYPTO", scale: 6 },
];

describe("system currency catalog", () => {
  it("ships the supported currencies", async () => {
    const rows = (
      await db.query(`SELECT code, kind, scale FROM currency WHERE "ledgerId" IS NULL AND code = ANY($1) ORDER BY code`, [CATALOG.map((c) => c.code)])
    ).rows;
    expect(rows).toEqual(CATALOG);
  });

  it("matches the catalog the application exposes, names included", async () => {
    const rows = (await db.query(`SELECT code, name, kind, scale FROM currency WHERE "ledgerId" IS NULL ORDER BY code`)).rows;
    expect(rows).toEqual([...SYSTEM_CURRENCIES].sort((a, b) => (a.code < b.code ? -1 : 1)).map((c) => ({ code: c.code, name: c.name, kind: c.kind, scale: c.scale })));
  });

  it("is readable by the application role under any ledger scope, and cannot be extended by it", async () => {
    const w = await newWorld();
    await db.withClient(async (c) => {
      await c.query("BEGIN");
      await c.query(`SET LOCAL ROLE ohmygold_app`);
      await c.query(`SELECT set_config('app.ledger_id', $1, true)`, [w.ledgerId]);
      const visible = await c.query(`SELECT code FROM currency WHERE "ledgerId" IS NULL AND code = ANY($1)`, [CATALOG.map((x) => x.code)]);
      expect(visible.rowCount).toBe(CATALOG.length);
      await c.query("SAVEPOINT s");
      await expectSqlError(
        c.query(`INSERT INTO currency (id, code, name, kind, scale, "createdBy") VALUES ($1, 'XXX', 'Smuggled', 'FIAT', 2, 'app')`, [newId()]),
        SQLSTATE.insufficientPrivilege,
      );
      await c.query("ROLLBACK");
    });
  });
});
