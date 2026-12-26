import { describe, expect, it } from "vitest";
import { IdempotencyConflictError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupWalletWorld } from "@/server/application/testing/wallet-world";
import { AlreadyReversedError } from "@/server/domain";

const NOW = "2026-03-10T15:00:00.000Z";
const at = (date: string) => `${date}T12:00:00.000Z`;

async function setup() {
  const wallet = await setupWalletWorld();
  const { id, run, record } = wallet;
  const spend = (account: string, amount: string, date: string, over: Record<string, unknown> = {}) =>
    record({ kind: "EXPENSE", accountId: id(account), categoryId: wallet.category("Comida"), amount, at: at(date), note: "", ...over });
  await record({ kind: "OPENING", accountId: id("Dólares"), amount: "100" });
  const operationOf = async (operationId: string) => (await run("read", (tx) => tx.operations.get(operationId)))!;
  return { ...wallet, spend, operationOf };
}

describe("removeWalletMovement", () => {
  it("annuls with a fixed reason, the movement's own date and the audit row of any reversal", async () => {
    const { spend, remove, operationOf, movements, run } = await setup();
    const lunch = await spend("Banco", "250", "2026-03-05");
    const removed = await remove(lunch.operationId);
    expect(removed).toEqual({ reversalOperationId: expect.any(String), replayed: false });
    const reversal = await operationOf(removed.reversalOperationId);
    expect(reversal).toMatchObject({ type: "REVERSAL", reversesOperationId: lunch.operationId, description: "Anulado desde el inicio" });
    expect(reversal.effectiveAt.toISOString()).toBe(at("2026-03-05"));
    expect((await movements()).map((m) => m.operationId)).not.toContain(lunch.operationId);
    expect(await run("read", (tx) => tx.audit.head())).toMatchObject({
      action: "OPERATION_REVERSED",
      entityId: removed.reversalOperationId,
      actorId: OWNER.userId,
      before: { operationId: lunch.operationId, type: "EXPENSE", description: "" },
      after: { reversalOperationId: removed.reversalOperationId, reason: "Anulado desde el inicio" },
    });
  });

  it("lets the latest dollar expense be recorded again with its date", async () => {
    const { spend, remove, operationOf } = await setup();
    const lunch = await spend("Dólares", "10", "2026-03-05");
    const { reversalOperationId } = await remove(lunch.operationId);
    expect((await operationOf(reversalOperationId)).effectiveAt.toISOString()).toBe(at("2026-03-05"));
    await expect(spend("Dólares", "10", "2026-03-05")).resolves.toMatchObject({ replayed: false });
  });

  it("keeps the movement's date behind later dollar activity", async () => {
    const { spend, remove, operationOf } = await setup();
    const lunch = await spend("Dólares", "10", "2026-03-05");
    await spend("Dólares", "5", "2026-03-07");
    const { reversalOperationId } = await remove(lunch.operationId);
    expect((await operationOf(reversalOperationId)).effectiveAt.toISOString()).toBe(at("2026-03-05"));
  });

  it("dates the reversal now when the movement's date is locked, and answers a repeated request once", async () => {
    const { spend, remove, operationOf, seqCount, world, run } = await setup();
    const lunch = await spend("Dólares", "10", "2026-03-05");
    await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-05" }));
    const first = await remove(lunch.operationId, "undo");
    expect((await operationOf(first.reversalOperationId)).effectiveAt.toISOString()).toBe(NOW);
    const before = await seqCount();
    world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
    expect(await remove(lunch.operationId, "undo")).toEqual({ ...first, replayed: true });
    expect(await seqCount()).toBe(before);
  });

  it("annuls an income that was already spent, leaving the account short", async () => {
    const { id, category, record, spend, remove, overview } = await setup();
    const income = await record({ kind: "INCOME", accountId: id("Dólares"), categoryId: category("Sueldo"), amount: "10", at: at("2026-03-05"), note: "" });
    await spend("Dólares", "105", "2026-03-06");
    await expect(remove(income.operationId)).resolves.toMatchObject({ replayed: false });
    expect((await overview()).accounts.find((a) => a.accountId === id("Dólares"))).toMatchObject({ balance: "-5" });
  });

  it("refuses, writing nothing, what cannot be annulled", async () => {
    const { spend, remove, seqCount } = await setup();
    const lunch = await spend("Banco", "1", "2026-03-05", { idempotencyKey: "lunch" });
    const dinner = await spend("Banco", "2", "2026-03-05");
    await remove(dinner.operationId, "dinner");
    const before = await seqCount();
    await expect(remove(lunch.operationId, "lunch")).rejects.toThrow(IdempotencyConflictError);
    await expect(remove(lunch.operationId, "dinner")).rejects.toThrow(IdempotencyConflictError);
    await expect(remove(dinner.operationId, "again")).rejects.toThrow(AlreadyReversedError);
    await expect(remove("00000000-0000-4000-8000-000000000000")).rejects.toThrow(OperationNotFoundError);
    await expect(remove("nope")).rejects.toThrow(ValidationError);
    expect(await seqCount()).toBe(before);
  });
});
