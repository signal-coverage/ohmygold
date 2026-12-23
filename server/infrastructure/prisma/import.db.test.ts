import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { largeWorkbook } from "@/server/application/testing/large-workbook";
import { FILE_HASH } from "@/server/application/testing/rich-ledger";
import { importWorkbook } from "@/server/application/use-cases/import-workbook";
import { previewImport } from "@/server/application/use-cases/preview-import";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { OWNER, realDeps } from "@/server/infrastructure/prisma/testing/world";

const OPERATIONS = 2_000;

const database = migratedDatabase();

let db: Db;
beforeAll(async () => {
  // The embedded server copies every written row into its own log, which only slows this volume down (and its shutdown).
  const copying = await database.query(`SELECT tgrelid::regclass::text AS name FROM pg_trigger WHERE tgname = 'prisma_dev_wal_capture'`);
  for (const { name } of copying.rows as { name: string }[]) await database.query(`ALTER TABLE ${name} DISABLE TRIGGER prisma_dev_wal_capture`);
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

const rows = async (table: string): Promise<number> => (await database.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;
const timed = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
  const start = performance.now();
  const result = await fn();
  process.stderr.write(`${what}: ${((performance.now() - start) / 1000).toFixed(1)} s for ${OPERATIONS} operations\n`);
  return result;
};

describe("a large workbook on the real database", () => {
  it(`imports ${OPERATIONS} operations in one transaction`, async () => {
    const data = await largeWorkbook(OPERATIONS);
    const { deps } = realDeps(db, new Date("2026-04-01T00:00:00.000Z"));
    const input = { actor: OWNER, data, fileHash: FILE_HASH, name: "Large" };



    const ledgerId = randomUUID();
    expect(await timed("import", () => importWorkbook(deps, { ...input, ledgerId, mode: "new" }))).toEqual({ ledgerId, replayed: false });
    expect([await rows("ledger"), await rows("operation"), await rows("import_record")]).toEqual([1, OPERATIONS, 1]);
    expect(await runIntegrityCheck(deps, { ledgerId, actor: OWNER })).toMatchObject({ findings: [], checkedEntries: OPERATIONS });
    expect(await importWorkbook(deps, { ...input, ledgerId, mode: "new" })).toEqual({ ledgerId, replayed: true });

    const empty = { ...input, data: { ...data, operations: [], journal: [] } };
    expect(await previewImport(deps, empty)).toMatchObject({ ok: true, warnings: [{ code: "ALREADY_IMPORTED", importedAt: "2026-04-01T00:00:00.000Z" }] });
    expect([await rows("ledger"), await rows("operation"), await rows("import_record")]).toEqual([1, OPERATIONS, 1]);
  }, 600_000);
});
