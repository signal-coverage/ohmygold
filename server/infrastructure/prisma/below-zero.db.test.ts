import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BalanceBelowZeroError } from "@/server/application/errors";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { bootstrapLedger, realDeps, WRITE_TABLES } from "@/server/infrastructure/prisma/testing/world";

const database = migratedDatabase();

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

/** How many rows of the ledger each table a write touches holds, and its last entry number. */
async function counts(ledgerId: string): Promise<Record<string, number>> {
  const rows = await Promise.all(
    WRITE_TABLES.map(async (table) => [table, (await database.query(`SELECT count(*)::int AS n FROM ${table} WHERE "ledgerId" = $1`, [ledgerId])).rows[0].n as number] as const),
  );
  const lastSeq = (await database.query(`SELECT "lastSeq"::text AS n FROM ledger WHERE id = $1`, [ledgerId])).rows[0].n as string;
  return { ...Object.fromEntries(rows), lastSeq: Number(lastSeq) };
}

describe("leaving money below zero, on the real database", () => {
  it("sees what the open transaction wrote, rolls all of it back, and saves once confirmed", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);
    await post(commands.income("10"));
    const spent = await post(commands.expense("4"));
    const before = await counts(ledgerId);
    const correction = { ledgerId, actor, operationId: spent.operationId, reason: "it was 15", replacement: commands.expense("15") };

    const refusal = await correctOperation(deps, correction).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(BalanceBelowZeroError);
    expect((refusal as BalanceBelowZeroError).accounts).toMatchObject([{ name: "Bank USDC", currency: "USDC", current: "6", resulting: "-5" }]);
    expect(await counts(ledgerId)).toEqual(before);

    await expect(correctOperation(deps, { ...correction, confirmed: true })).resolves.toMatchObject({ replayed: false });
    expect(await counts(ledgerId)).toMatchObject({ operation: before.operation! + 2, journal_entry: before.journal_entry! + 2, lastSeq: before.lastSeq! + 2 });
  });
});
