import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";
import { createDb, type Db } from "@/server/db/client";
import { migratedDatabase } from "@/server/db/testing/database";
import { AccountCurrencyMismatchError, computeBalances, d, verifyChain } from "@/server/domain";
import { bootstrapLedger, OWNER, realDeps, WRITE_TABLES } from "@/server/infrastructure/prisma/testing/world";

const database = migratedDatabase();

let db: Db;
beforeAll(() => {
  db = createDb(database.url);
});
afterAll(async () => {
  await db.close();
});

async function counts(ledgerId: string): Promise<Record<string, number>> {
  const entries = await Promise.all(
    WRITE_TABLES.map(async (table) => [table, (await database.query(`SELECT count(*)::int AS n FROM ${table} WHERE "ledgerId" = $1`, [ledgerId])).rows[0].n as number] as const),
  );
  const lastSeq = (await database.query(`SELECT "lastSeq"::text AS n FROM ledger WHERE id = $1`, [ledgerId])).rows[0].n as string;
  return { ...Object.fromEntries(entries), lastSeq: Number(lastSeq) };
}

describe("write side, end to end on the real database", () => {
  it("runs the whole scenario and ends with a ledger that checks clean", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, ids, commands, post } = await bootstrapLedger(deps);

    await post(commands.income("1000", { effectiveAt: "2026-03-10T10:00:00.000Z" }));
    const sale = await post(commands.sellUsdc("400", "492000.00", { effectiveAt: "2026-03-10T11:00:00.000Z" }));
    await post(commands.expense("10", { effectiveAt: "2026-03-10T12:00:00.000Z" }));
    await post(commands.transfer("100", { effectiveAt: "2026-03-10T13:00:00.000Z" }));
    const lunch = await post(commands.expense("5", { assetAccountId: ids.wallet, effectiveAt: "2026-03-10T14:00:00.000Z" }));

    await correctOperation(deps, { ledgerId, actor, operationId: lunch.operationId, reason: "it was 6", replacement: commands.expense("6", { assetAccountId: ids.wallet, effectiveAt: "2026-03-10T14:00:00.000Z" }) });
    await reverseOperation(deps, { ledgerId, actor, operationId: sale.operationId, idempotencyKey: "undo-sale", reason: "sold at the wrong price" });

    const report = await runIntegrityCheck(deps, { ledgerId, actor });
    expect(report.findings).toEqual([]);
    expect(report.checkedEntries).toBe(8);

    const { entries, audit } = await deps.uow.run({ ledgerId, actor: OWNER, mode: "read" }, async (tx) => ({ entries: await tx.entries.all(), audit: await tx.audit.all() }));
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
    expect(report.auditHead).toEqual({ seq: audit.at(-1)?.seq, hash: audit.at(-1)?.hash });

    const sql = (
      await database.query(
        `SELECT "accountId"::text AS id, sum(amount)::text AS native, sum("functionalAmount")::text AS functional FROM posting WHERE "ledgerId" = $1 GROUP BY "accountId"`,
        [ledgerId],
      )
    ).rows as { id: string; native: string; functional: string }[];
    const derived = computeBalances(entries);
    expect(sql.length).toBeGreaterThan(0);
    for (const row of sql) {
      expect(d(row.native).equals(derived.get(row.id)?.native ?? d("0")), `native balance of ${row.id}`).toBe(true);
      expect(d(row.functional).equals(derived.get(row.id)?.functional ?? d("0")), `functional balance of ${row.id}`).toBe(true);
    }
    // 1000 earned, 10 and 6 spent, 100 sitting in the wallet: the sale was reversed, so nothing left the bank for pesos.
    expect(d(sql.find((r) => r.id === ids.bank)?.native ?? "0").toFixed()).toBe("890");
    expect(d(sql.find((r) => r.id === ids.wallet)?.native ?? "0").toFixed()).toBe("94");
    expect(d(sql.find((r) => r.id === ids.cash)?.native ?? "0").toFixed()).toBe("0");
  });

  it("replays an idempotent operation without writing a single row", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, commands, post } = await bootstrapLedger(deps);
    const command = commands.income("25");
    const first = await post(command);
    const before = await counts(ledgerId);
    const again = await post(command);
    expect(again).toMatchObject({ operationId: first.operationId, entryId: first.entryId, seq: first.seq, replayed: true });
    expect(await counts(ledgerId)).toEqual(before);
  });

  it("lets a mistaken, reversed entry be entered again at an earlier date", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);
    const mistaken = await post(commands.income("25", { effectiveAt: "2026-03-10T10:00:00.000Z" }));
    await reverseOperation(deps, { ledgerId, actor, operationId: mistaken.operationId, idempotencyKey: "undo-mistake", reason: "wrong date" });
    await expect(post(commands.income("25", { effectiveAt: "2026-03-09T10:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
    expect((await runIntegrityCheck(deps, { ledgerId, actor })).findings).toEqual([]);
  });

  it("dates a reversal like its original and takes an expense dated before it", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, actor, commands, post } = await bootstrapLedger(deps);
    await post(commands.income("10", { effectiveAt: "2026-03-09T10:00:00.000Z" }));
    const spent = await post(commands.expense("10", { effectiveAt: "2026-03-09T11:00:00.000Z" }));
    const reversed = await reverseOperation(deps, { ledgerId, actor, operationId: spent.operationId, idempotencyKey: "undo-expense", reason: "entered twice" });
    const reversal = await deps.uow.run({ ledgerId, actor, mode: "read" }, (tx) => tx.operations.get(reversed.reversalOperationId));
    expect(reversal?.effectiveAt.toISOString()).toBe("2026-03-09T11:00:00.000Z");
    await expect(post(commands.expense("4", { effectiveAt: "2026-03-09T10:30:00.000Z" }))).resolves.toMatchObject({ replayed: false });
    expect((await runIntegrityCheck(deps, { ledgerId, actor })).findings).toEqual([]);
  });

  it("leaves the ledger untouched when an operation is rejected", async () => {
    const { deps } = realDeps(db);
    const { ledgerId, ids, commands, post } = await bootstrapLedger(deps);
    await post(commands.income("25"));
    const before = await counts(ledgerId);
    // Pesos into a USDC account: refused only when planning, after the two clearing accounts were created.
    await expect(post(commands.sellUsdc("5", "6000", { toAccountId: ids.wallet }))).rejects.toBeInstanceOf(AccountCurrencyMismatchError);
    expect(await counts(ledgerId)).toEqual(before);
  });
});
