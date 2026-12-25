import { describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { ForbiddenError, IdempotencyConflictError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { AlreadyReversedError, CannotReverseReversalError, LedgerArchivedError, LotInUseError, PeriodLockedError, ReversalDateError, d, verifyChain } from "@/server/domain";

async function setup() {
  const base = await setupPostingWorld();
  let counter = 0;
  const reverse = (operationId: string, over: { idempotencyKey?: string; reason?: string; effectiveAt?: Date } = {}) =>
    reverseOperation(base.world.deps, { ledgerId: base.ledgerId, actor: OWNER, operationId, idempotencyKey: over.idempotencyKey ?? `reverse-${++counter}`, reason: over.reason ?? "entered by mistake", ...(over.effectiveAt && { effectiveAt: over.effectiveAt }) });
  return { ...base, reverse };
}

describe("reverseOperation", () => {
  it("mirrors the entry so every account nets to zero, as a REVERSAL linked to the original", async () => {
    const { post, commands, reverse, run } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
    const original = await post(commands.expenseArs("250"));
    const reversed = await reverse(original.operationId);
    expect(reversed).toMatchObject({ replayed: false, seq: original.seq + 1 });

    const { entries, operation } = await run("read", async (tx) => ({ entries: await tx.entries.all(), operation: await tx.operations.get(reversed.reversalOperationId) }));
    expect(operation).toMatchObject({ type: "REVERSAL", reversesOperationId: original.operationId, description: "entered by mistake", ruleVersion: 1 });
    const mirror = entries.find((e) => e.id === reversed.entryId);
    expect(mirror).toMatchObject({ kind: "REVERSAL", reversesEntryId: original.entryId, operationId: reversed.reversalOperationId });
    const pair = entries.filter((e) => e.operationId === original.operationId || e.operationId === reversed.reversalOperationId);
    const net = new Map<string, string>();
    for (const posting of pair.flatMap((e) => e.postings)) net.set(posting.accountId, d(net.get(posting.accountId) ?? "0").plus(posting.amount).toFixed());
    expect([...net.values()].every((v) => d(v).isZero())).toBe(true);
  });

  it("copies the original rate snapshots instead of looking rates up again", async () => {
    const { post, commands, reverse, run, world } = await setup();
    const original = await post(commands.income());
    world.clock.set(new Date("2026-06-01T12:00:00.000Z")); // far past the rate's max age: a lookup would fail
    const reversed = await reverse(original.operationId);
    const [first, mirror] = await run("read", async (tx) => [await tx.entries.forOperation(original.operationId), await tx.entries.forOperation(reversed.reversalOperationId)] as const);
    expect(mirror?.postings.map((p) => [p.rate.rate.toFixed(), p.rate.source, p.rate.origin, p.rate.effectiveAt.toISOString()])).toEqual(
      first?.postings.map((p) => [p.rate.rate.toFixed(), p.rate.source, p.rate.origin, p.rate.effectiveAt.toISOString()]),
    );
    expect(mirror?.postings.map((p) => p.amount.toFixed())).toEqual(first?.postings.map((p) => p.amount.negated().toFixed()));
    expect(mirror?.postings.map((p) => p.functionalAmount.toFixed())).toEqual(first?.postings.map((p) => p.functionalAmount.negated().toFixed()));
  });

  it("restores exactly the lots an expense consumed", async () => {
    const { post, commands, reverse, run } = await setup();
    await post(commands.income());
    const expense = await post(commands.expenseUsdc("4", { effectiveAt: "2026-03-11T12:00:00.000Z" }));
    const [spent] = await run("read", (tx) => tx.lots.all());
    expect([spent?.qtyRemaining.toFixed(), spent?.costRemainingFunctional.toFixed()]).toEqual(["6", "7200"]);
    await reverse(expense.operationId);
    const [restored] = await run("read", (tx) => tx.lots.all());
    expect([restored?.qtyRemaining.toFixed(), restored?.costRemainingFunctional.toFixed(), restored?.voided]).toEqual(["10", "12000", false]);
  });

  it("voids the lot an unspent income created", async () => {
    const { post, commands, reverse, run } = await setup();
    const income = await post(commands.income());
    await reverse(income.operationId);
    const [lot] = await run("read", (tx) => tx.lots.all());
    expect([lot?.qtyRemaining.toFixed(), lot?.costRemainingFunctional.toFixed(), lot?.voided]).toEqual(["0", "0", true]);
  });

  it("refuses to reverse an income whose lot was partly spent, and writes nothing", async () => {
    const { post, commands, reverse, stats } = await setup();
    const income = await post(commands.income());
    await post(commands.expenseUsdc("4", { effectiveAt: "2026-03-11T12:00:00.000Z" }));
    const before = await stats();
    await expect(reverse(income.operationId)).rejects.toBeInstanceOf(LotInUseError);
    expect(await stats()).toEqual(before);
  });

  describe("dating", () => {
    it("dates the mirror like its original by default, so a January expense annulled in February leaves January at zero", async () => {
      const { post, commands, reverse, run, world, ids } = await setup();
      world.clock.set(new Date("2026-02-10T15:00:00.000Z"));
      const original = await post(commands.expenseArs("100000", { effectiveAt: "2026-01-15T12:00:00.000Z" }));
      const reversed = await reverse(original.operationId);
      expect((await run("read", (tx) => tx.operations.get(reversed.reversalOperationId)))?.effectiveAt.toISOString()).toBe("2026-01-15T12:00:00.000Z");
      const cash = new Map<string, string>();
      for (const entry of await run("read", (tx) => tx.entries.all())) {
        const month = entry.effectiveAt.toISOString().slice(0, 7);
        for (const posting of entry.postings.filter((p) => p.accountId === ids.cash)) cash.set(month, d(cash.get(month) ?? "0").plus(posting.amount).toFixed());
      }
      expect([...cash]).toEqual([["2026-01", "0"]]);
    });

    it("dates it now on the caller's wall clock when the original's date is locked: reversed at 22:00, it keeps that day", async () => {
      const { post, commands, reverse, run, world } = await setup();
      const original = await post(commands.opening());
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      world.clock.set(new Date("2026-03-19T22:00:00.000Z"));
      const reversed = await reverse(original.operationId);
      const operation = await run("read", (tx) => tx.operations.get(reversed.reversalOperationId));
      expect(operation?.effectiveDate).toBe("2026-03-19");
      expect(operation?.effectiveAt.toISOString()).toBe("2026-03-19T22:00:00.000Z");
    });

    it("lands in the open period when the original is in a locked one", async () => {
      const { post, commands, reverse, run, world } = await setup();
      const original = await post(commands.opening());
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const reversed = await reverse(original.operationId);
      expect((await run("read", (tx) => tx.operations.get(reversed.reversalOperationId)))?.effectiveDate).toBe("2026-03-20");
    });

    it("refuses an explicit date inside a locked period, and writes nothing", async () => {
      const { post, commands, reverse, run, stats, world } = await setup();
      const original = await post(commands.opening({ effectiveAt: "2026-03-02T12:00:00.000Z" }));
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-15" }));
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const before = await stats();
      await expect(reverse(original.operationId, { effectiveAt: new Date("2026-03-05T12:00:00.000Z") })).rejects.toBeInstanceOf(PeriodLockedError);
      expect(await stats()).toEqual(before);
    });

    it("refuses an explicit date before the original or in the future, and writes nothing", async () => {
      const { post, commands, reverse, stats, world } = await setup();
      const original = await post(commands.opening());
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const before = await stats();
      await expect(reverse(original.operationId, { effectiveAt: new Date("2026-02-01T12:00:00.000Z") })).rejects.toBeInstanceOf(ReversalDateError);
      await expect(reverse(original.operationId, { effectiveAt: new Date("2099-01-01T12:00:00.000Z") })).rejects.toBeInstanceOf(ReversalDateError);
      expect(await stats()).toEqual(before);
    });

    it("dates the mirror at the original's own instant when the original is future-dated", async () => {
      const { post, commands, reverse, run } = await setup();
      const original = await post(commands.opening({ effectiveAt: "2026-04-01T12:00:00.000Z" })); // the clock is 2026-03-10
      const reversed = await reverse(original.operationId);
      expect((await run("read", (tx) => tx.operations.get(reversed.reversalOperationId)))?.effectiveAt.toISOString()).toBe("2026-04-01T12:00:00.000Z");
    });

    it("takes any date from the original's to now, behind later movements of the same account too", async () => {
      const { post, commands, reverse, run } = await setup();
      await post(commands.income({ effectiveAt: "2026-03-09T10:00:00.000Z" }));
      const spent = await post(commands.expenseUsdc("10", { effectiveAt: "2026-03-09T11:00:00.000Z" }));
      await post(commands.income({ effectiveAt: "2026-03-10T10:00:00.000Z" }));
      await post(commands.expenseUsdc("4", { effectiveAt: "2026-03-10T11:00:00.000Z" }));
      const reversed = await reverse(spent.operationId, { effectiveAt: new Date("2026-03-09T12:00:00.000Z") });
      expect((await run("read", (tx) => tx.operations.get(reversed.reversalOperationId)))?.effectiveAt.toISOString()).toBe("2026-03-09T12:00:00.000Z");
    });

    it("accepts a draw dated before the reversal that restored its lot", async () => {
      const { post, commands, reverse } = await setup();
      await post(commands.income({ effectiveAt: "2026-03-09T10:00:00.000Z" }));
      const spent = await post(commands.expenseUsdc("10", { effectiveAt: "2026-03-09T11:00:00.000Z" }));
      await reverse(spent.operationId, { effectiveAt: new Date("2026-03-10T12:00:00.000Z") });
      await expect(post(commands.expenseUsdc("4", { effectiveAt: "2026-03-09T12:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
    });

    it("lets a mistaken income that was reversed be entered again at the right, earlier date", async () => {
      const { post, commands, reverse } = await setup();
      const mistaken = await post(commands.income({ effectiveAt: "2026-03-10T10:00:00.000Z" }));
      await reverse(mistaken.operationId);
      await expect(post(commands.income({ effectiveAt: "2026-03-09T10:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
    });

    it("accepts an explicit date in an open period", async () => {
      const { post, commands, reverse, run, world } = await setup();
      const original = await post(commands.opening());
      world.clock.set(new Date("2026-03-20T15:00:00.000Z"));
      const reversed = await reverse(original.operationId, { effectiveAt: new Date("2026-03-12T12:00:00.000Z") });
      expect((await run("read", (tx) => tx.operations.get(reversed.reversalOperationId)))?.effectiveDate).toBe("2026-03-12");
    });
  });

  describe("what cannot be reversed", () => {
    it("an operation that was already reversed", async () => {
      const { post, commands, reverse, stats } = await setup();
      const original = await post(commands.opening());
      await reverse(original.operationId);
      const before = await stats();
      await expect(reverse(original.operationId)).rejects.toBeInstanceOf(AlreadyReversedError);
      expect(await stats()).toEqual(before);
    });

    it("a reversal", async () => {
      const { post, commands, reverse } = await setup();
      const original = await post(commands.opening());
      const reversed = await reverse(original.operationId);
      await expect(reverse(reversed.reversalOperationId)).rejects.toBeInstanceOf(CannotReverseReversalError);
    });

    it("an operation that does not exist in this ledger", async () => {
      const { reverse } = await setup();
      await expect(reverse("00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(OperationNotFoundError);
    });

    it("anything in an archived ledger", async () => {
      const { post, commands, reverse, run } = await setup();
      const original = await post(commands.opening());
      await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
      await expect(reverse(original.operationId)).rejects.toBeInstanceOf(LedgerArchivedError);
    });
  });

  describe("idempotency", () => {
    it("replays the same key and request without writing anything", async () => {
      const { post, commands, reverse, stats } = await setup();
      const original = await post(commands.opening());
      const first = await reverse(original.operationId, { idempotencyKey: "undo-1" });
      const before = await stats();
      const replay = await reverse(original.operationId, { idempotencyKey: "undo-1" });
      expect(replay).toEqual({ ...first, replayed: true });
      expect(await stats()).toEqual(before);
    });

    it("replays a defaulted reversal after the date it would take has changed, storing only what was asked", async () => {
      const { post, commands, reverse, run, world } = await setup();
      const original = await post(commands.opening());
      const first = await reverse(original.operationId, { idempotencyKey: "undo-1" });
      expect((await run("read", (tx) => tx.operations.get(first.reversalOperationId)))?.payload).toMatchObject({ effectiveAt: null });
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-10" }));
      world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
      expect(await reverse(original.operationId, { idempotencyKey: "undo-1" })).toEqual({ ...first, replayed: true });
    });

    it("conflicts when the key comes back for another reason", async () => {
      const { post, commands, reverse } = await setup();
      const original = await post(commands.opening());
      await reverse(original.operationId, { idempotencyKey: "undo-1", reason: "typo" });
      await expect(reverse(original.operationId, { idempotencyKey: "undo-1", reason: "something else" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("does not let the key of a posted operation be reused for a reversal", async () => {
      const { post, commands, reverse } = await setup();
      const original = await post(commands.opening({ idempotencyKey: "taken" }));
      await expect(reverse(original.operationId, { idempotencyKey: "taken" })).rejects.toBeInstanceOf(IdempotencyConflictError);
    });
  });

  it("requires a reason", async () => {
    const { post, commands, reverse } = await setup();
    const original = await post(commands.opening());
    await expect(reverse(original.operationId, { reason: "   " })).rejects.toBeInstanceOf(ValidationError);
  });

  it("audits the reversal and keeps the chain valid", async () => {
    const { post, commands, reverse, run, ledgerId } = await setup();
    const original = await post(commands.opening());
    const reversed = await reverse(original.operationId, { reason: "wrong account" });
    const audit = await run("read", (tx) => tx.audit.all());
    const row = audit.find((r) => r.action === "OPERATION_REVERSED");
    expect(row).toMatchObject({ entityType: "operation", entityId: reversed.reversalOperationId, actorId: OWNER.userId });
    expect(row?.before).toMatchObject({ operationId: original.operationId });
    expect(row?.after).toMatchObject({ reversalOperationId: reversed.reversalOperationId, entryId: reversed.entryId, reason: "wrong account" });
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
  });

  it("forbids a VIEWER", async () => {
    const { post, commands, run, world, ledgerId } = await setup();
    const original = await post(commands.opening());
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(reverseOperation(world.deps, { ledgerId, actor: { userId: "viewer" }, operationId: original.operationId, idempotencyKey: "k", reason: "r" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
