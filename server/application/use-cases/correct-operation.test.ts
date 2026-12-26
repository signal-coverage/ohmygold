import { describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { IdempotencyConflictError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { CannotReverseReversalError, CurrencyNettingError, PeriodLockedError, d, verifyChain } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  const correct = (operationId: string, replacement: unknown, over: { reason?: string; reverseAt?: Date; redateIfLocked?: boolean; categoryId?: string } = {}) =>
    correctOperation(base.world.deps, {
      ledgerId: base.ledgerId,
      actor: OWNER,
      operationId,
      reason: over.reason ?? "wrong amount",
      replacement,
      ...(over.reverseAt && { reverseAt: over.reverseAt }),
      ...(over.categoryId !== undefined && { categoryId: over.categoryId }),
      ...(over.redateIfLocked !== undefined && { redateIfLocked: over.redateIfLocked }),
    });
  return { ...base, correct };
}

describe("correctOperation", () => {
  it("reverses the original and posts the replacement, linked, in one call", async () => {
    const { post, commands, correct, run } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
    const original = await post(commands.expenseArs("250"));
    const result = await correct(original.operationId, commands.expenseArs("300"));
    expect(result.replayed).toBe(false);

    const { reversal, replacement, mirror } = await run("read", async (tx) => ({
      reversal: await tx.operations.get(result.reversalOperationId),
      replacement: await tx.operations.get(result.operationId),
      mirror: await tx.operations.reversalOf(original.operationId),
    }));
    expect(reversal).toMatchObject({ type: "REVERSAL", reversesOperationId: original.operationId });
    expect(mirror?.id).toBe(result.reversalOperationId);
    expect(replacement).toMatchObject({ type: "EXPENSE", supersedesOperationId: original.operationId });
  });

  it("leaves the books as if only the replacement had been entered", async () => {
    const { post, commands, correct, run, ids } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
    const original = await post(commands.expenseArs("250"));
    await correct(original.operationId, commands.expenseArs("300"));
    const cash = await run("read", async (tx) => (await tx.entries.all()).flatMap((e) => e.postings).filter((p) => p.accountId === ids.cash).reduce((sum, p) => sum.plus(p.amount), d("0")));
    expect(cash.toFixed()).toBe("4700");
  });

  it("keeps who and when the original was first recorded, even through a second correction", async () => {
    const { post, commands, correct, run, world } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
    const original = await post(commands.expenseArs("250"));
    const first = await run("read", (tx) => tx.operations.get(original.operationId));
    world.clock.set(new Date("2026-03-12T15:00:00.000Z"));
    const once = await correct(original.operationId, commands.expenseArs("300"));
    world.clock.set(new Date("2026-03-13T15:00:00.000Z"));
    const twice = await correct(once.operationId, commands.expenseArs("310"));
    const second = await run("read", (tx) => tx.operations.get(twice.operationId));
    expect(second).toMatchObject({ supersedesOperationId: once.operationId, originalCreatedBy: first?.createdBy });
    expect(second?.originalRecordedAt?.toISOString()).toBe(first?.recordedAt.toISOString());
  });

  it("writes one audit row for the whole correction, with the original and the replacement", async () => {
    const { post, commands, correct, run, ledgerId } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
    const original = await post(commands.expenseArs("250"));
    const before = await run("read", (tx) => tx.audit.all());
    const result = await correct(original.operationId, commands.expenseArs("300"), { reason: "typo in the amount" });
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit).toHaveLength(before.length + 1);
    const row = audit.at(-1);
    expect(row).toMatchObject({ action: "OPERATION_CORRECTED", entityType: "operation", entityId: result.operationId, actorId: OWNER.userId });
    expect(row?.before).toMatchObject({ operationId: original.operationId, payload: { type: "EXPENSE", lines: [{ amount: { amount: "250" } }] } });
    expect(row?.after).toMatchObject({ reversalOperationId: result.reversalOperationId, reason: "typo in the amount", payload: { type: "EXPENSE", lines: [{ amount: { amount: "300" } }] } });
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
  });

  it("replaces an income that was already partly spent, leaving what the corrected one brought less what was spent", async () => {
    const { post, commands, correct, run, ids } = await setup();
    const original = await post(commands.income());
    await post(commands.expenseUsdc("4", { effectiveAt: "2026-03-11T12:00:00.000Z" }));
    const salary = (commands.income().incomeLines as Array<{ accountId: string }>)[0]!.accountId;
    await correct(original.operationId, commands.income({ incomeLines: [{ accountId: salary, amount: { currency: "USDC", amount: "20" } }] }));
    const held = await run("read", async (tx) => (await tx.entries.all()).flatMap((e) => e.postings).filter((p) => p.accountId === ids.bank).reduce((sum, p) => sum.plus(p.amount), d("0")));
    expect(held.toFixed()).toBe("16");
  });

  describe("atomicity", () => {
    it("does not persist the reversal when the replacement is rejected while it is planned", async () => {
      const { world, ledgerId, ids, post, commands, correct, run, stats } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      // Another type than the original's, so it names its own category.
      const { id: categoryId } = await createCategory(world.deps, { ledgerId, actor: OWNER, type: "INCOME", name: "Sueldo", icon: "salary", colour: "emerald" });
      const before = await stats();
      // USDC into the peso account: only planning, after the reversal is written, finds it.
      await expect(correct(original.operationId, commands.income({ assetAccountId: ids.cash }), { categoryId })).rejects.toBeInstanceOf(CurrencyNettingError);
      expect(await stats()).toEqual(before);
      expect(await run("read", (tx) => tx.operations.reversalOf(original.operationId))).toBeNull();
    });

    it("does not persist anything when the replacement is invalid", async () => {
      const { post, commands, correct, stats } = await setup();
      const original = await post(commands.opening());
      const before = await stats();
      await expect(correct(original.operationId, { type: "OPENING_BALANCE" })).rejects.toBeInstanceOf(ValidationError);
      expect(await stats()).toEqual(before);
    });
  });

  describe("idempotency", () => {
    it("replays the same replacement without writing anything", async () => {
      const { post, commands, correct, stats } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      const replacement = commands.expenseArs("300", { idempotencyKey: "fix-1" });
      const first = await correct(original.operationId, replacement);
      const before = await stats();
      const replay = await correct(original.operationId, replacement);
      expect(replay).toEqual({ ...first, replayed: true });
      expect(await stats()).toEqual(before);
    });

    it("conflicts when the replacement key comes back with another payload", async () => {
      const { post, commands, correct } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      await correct(original.operationId, commands.expenseArs("300", { idempotencyKey: "fix-1" }));
      await expect(correct(original.operationId, commands.expenseArs("999", { idempotencyKey: "fix-1" }))).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("does not treat a plain post with the same key and payload as a correction", async () => {
      const { post, commands, correct } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      const replacement = commands.expenseArs("300", { idempotencyKey: "shared" });
      await post(replacement);
      await expect(correct(original.operationId, replacement)).rejects.toBeInstanceOf(IdempotencyConflictError);
    });
  });

  describe("the date of the reversal", () => {
    /** An expense of 100000 ARS dated in January and corrected to 90000 in February. */
    async function january(over: { lockedThrough?: string } = {}) {
      const base = await setup();
      base.world.clock.set(new Date("2026-02-10T15:00:00.000Z"));
      const original = await base.post(base.commands.expenseArs("100000", { effectiveAt: "2026-01-15T12:00:00.000Z" }));
      if (over.lockedThrough !== undefined) await base.run("write", (tx) => tx.ledgers.update({ lockedThrough: over.lockedThrough }));
      const replacement = base.commands.expenseArs("90000", { effectiveAt: "2026-01-15T12:00:00.000Z" });
      const result = await base.correct(original.operationId, replacement, { redateIfLocked: true });
      const dates = await base.run("read", async (tx) =>
        [await tx.operations.get(result.reversalOperationId), await tx.operations.get(result.operationId)].map((o) => o?.effectiveAt.toISOString()),
      );
      const spent = new Map<string, string>();
      for (const entry of await base.run("read", (tx) => tx.entries.all())) {
        const month = entry.effectiveAt.toISOString().slice(0, 7);
        for (const posting of entry.postings.filter((p) => p.accountId === base.ids.food)) spent.set(month, d(spent.get(month) ?? "0").plus(posting.amount).toFixed());
      }
      return { dates, spent: Object.fromEntries(spent) };
    }

    it("is the original's own, so a January expense corrected in February stays in January", async () => {
      expect(await january()).toEqual({
        dates: ["2026-01-15T12:00:00.000Z", "2026-01-15T12:00:00.000Z"],
        spent: { "2026-01": "90000" },
      });
    });

    it("is the replacement's when the original's date is locked", async () => {
      expect(await january({ lockedThrough: "2026-01-31" })).toEqual({
        dates: ["2026-02-01T00:00:00.000Z", "2026-02-01T00:00:00.000Z"],
        spent: { "2026-01": "100000", "2026-02": "-10000" },
      });
    });
  });

  describe("the reversal of a locked original", () => {
    /** An expense of 250 ARS on 03-10, locked through 03-15, with the clock on 03-20. */
    async function locked() {
      const base = await setup();
      await base.post(base.commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await base.post(base.commands.expenseArs("250"));
      await base.run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      base.world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const operationOf = async (operationId: string) => (await base.run("read", (tx) => tx.operations.get(operationId)))!;
      return { ...base, original, operationOf };
    }
    const moved = "2026-03-17T12:00:00.000Z";

    it("takes the replacement's instant, which is not part of the request it stores", async () => {
      const { commands, correct, original, operationOf } = await locked();
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: moved }));
      const reversal = await operationOf(result.reversalOperationId);
      expect(reversal.effectiveAt.toISOString()).toBe(moved);
      expect(reversal.payload).toMatchObject({ effectiveAt: null });
    });

    it("is never later than now, however late the replacement is", async () => {
      const { commands, correct, original, operationOf } = await locked();
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: "2026-03-25T12:00:00.000Z" }));
      expect((await operationOf(result.reversalOperationId)).effectiveAt.toISOString()).toBe("2026-03-20T15:00:00.000Z");
    });

    it("yields to an explicit date", async () => {
      const { commands, correct, original, operationOf } = await locked();
      const reverseAt = new Date("2026-03-19T09:00:00.000Z");
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: moved }), { reverseAt });
      expect((await operationOf(result.reversalOperationId)).effectiveAt).toEqual(reverseAt);
    });

    it("lands where the redated replacement lands", async () => {
      const { commands, correct, original, operationOf } = await locked();
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: "2026-03-12T12:00:00.000Z" }), { redateIfLocked: true });
      const [reversal, replacement] = [await operationOf(result.reversalOperationId), await operationOf(result.operationId)];
      expect(replacement.effectiveAt.toISOString()).toBe("2026-03-16T00:00:00.000Z");
      expect(reversal.effectiveAt).toEqual(replacement.effectiveAt);
    });

    it("replays after the clock has moved, without writing anything", async () => {
      const { commands, correct, original, operationOf, stats, world } = await locked();
      const replacement = commands.expenseArs("300", { effectiveAt: moved });
      const first = await correct(original.operationId, replacement);
      const before = await stats();
      world.clock.set(new Date("2026-03-30T15:00:00.000Z"));
      expect(await correct(original.operationId, replacement)).toEqual({ ...first, replayed: true });
      expect(await stats()).toEqual(before);
      expect((await operationOf(first.reversalOperationId)).effectiveAt.toISOString()).toBe(moved);
    });

    it("leaves a locked replacement dated before the original to be refused for its own date", async () => {
      const { commands, correct, original, stats } = await locked();
      const before = await stats();
      const attempt = correct(original.operationId, commands.expenseArs("300", { effectiveAt: "2026-03-05T12:00:00.000Z" }));
      await expect(attempt).rejects.toBeInstanceOf(PeriodLockedError);
      await expect(attempt).rejects.toThrow("2026-03-05");
      expect(await stats()).toEqual(before);
    });
  });

  describe("dating around a locked period", () => {
    it("puts the reversal and the replacement in the open period", async () => {
      const { post, commands, correct, run, world } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: "2026-03-20T12:00:00.000Z" }));
      const dates = await run("read", async (tx) => [(await tx.operations.get(result.reversalOperationId))?.effectiveDate, (await tx.operations.get(result.operationId))?.effectiveDate]);
      expect(dates).toEqual(["2026-03-20", "2026-03-20"]);
    });

    it("refuses a replacement dated inside the locked period, and keeps the original untouched", async () => {
      const { post, commands, correct, run, stats, world } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await post(commands.expenseArs("250"));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const before = await stats();
      await expect(correct(original.operationId, commands.expenseArs("300"))).rejects.toBeInstanceOf(PeriodLockedError);
      expect(await stats()).toEqual(before);
    });
  });

  describe("redateIfLocked", () => {
    async function locked() {
      const base = await setup();
      await base.post(base.commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const original = await base.post(base.commands.expenseArs("250"));
      await base.run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      base.world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      return { ...base, original };
    }

    it("dates the replacement at the first open local day instead of refusing it", async () => {
      const { commands, correct, run, original } = await locked();
      const result = await correct(original.operationId, commands.expenseArs("300"), { redateIfLocked: true });
      const replacement = await run("read", (tx) => tx.operations.get(result.operationId));
      expect(replacement?.effectiveDate).toBe("2026-03-16");
      expect(replacement?.effectiveAt.toISOString()).toBe("2026-03-16T00:00:00.000Z");
      expect(replacement?.supersedesOperationId).toBe(original.operationId);
    });

    it("leaves a replacement that is already in the open period where it is", async () => {
      const { commands, correct, run, original } = await locked();
      const result = await correct(original.operationId, commands.expenseArs("300", { effectiveAt: "2026-03-18T12:00:00.000Z" }), { redateIfLocked: true });
      expect((await run("read", (tx) => tx.operations.get(result.operationId)))?.effectiveDate).toBe("2026-03-18");
    });

    it("is replay-safe with the same inputs", async () => {
      const { commands, correct, original } = await locked();
      const replacement = commands.expenseArs("300");
      const first = await correct(original.operationId, replacement, { redateIfLocked: true });
      expect(await correct(original.operationId, replacement, { redateIfLocked: true })).toMatchObject({ operationId: first.operationId, replayed: true });
    });

    it("still refuses without the flag", async () => {
      const { commands, correct, original } = await locked();
      await expect(correct(original.operationId, commands.expenseArs("300"))).rejects.toBeInstanceOf(PeriodLockedError);
    });
  });

  it("cannot correct a reversal, nor an operation that does not exist", async () => {
    const { post, commands, correct, world, ledgerId } = await setup();
    const original = await post(commands.opening());
    const reversed = await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: original.operationId, idempotencyKey: "undo", reason: "oops" });
    await expect(correct(reversed.reversalOperationId, commands.opening())).rejects.toBeInstanceOf(CannotReverseReversalError);
    await expect(correct("00000000-0000-4000-8000-000000000000", commands.opening())).rejects.toBeInstanceOf(OperationNotFoundError);
  });

  it("requires a reason", async () => {
    const { post, commands, correct } = await setup();
    const original = await post(commands.opening());
    await expect(correct(original.operationId, commands.opening(), { reason: " " })).rejects.toBeInstanceOf(ValidationError);
  });
});
