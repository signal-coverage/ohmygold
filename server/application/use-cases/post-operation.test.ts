import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { toChainRows } from "@/server/application/audit";
import { ForbiddenError, IdempotencyConflictError, NotAMemberError, OutOfOrderLotActivityError, ValidationError } from "@/server/application/errors";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { testWorld } from "@/server/application/testing/deps";
import { OWNER, SEEDED } from "@/server/application/testing/fixtures";
import { postOperation } from "@/server/application/use-cases/post-operation";
import {
  AccountClosedError,
  BeforeAccountOpenError,
  LedgerArchivedError,
  PeriodLockedError,
  RateNotFoundError,
  StaleRateError,
  d,
  verifyChain,
} from "@/server/domain";

const NOON = "2026-03-10T12:00:00.000Z";

async function setup() {
  const world = testWorld();
  const { ledgerId } = await world.seed();
  const run = <T>(mode: "read" | "write", fn: (tx: LedgerTx) => Promise<T>, actor: Actor = OWNER) => world.unitOfWork.run({ ledgerId, actor, mode }, fn);
  const ids = await run("write", async (tx) => {
    const all = await tx.accounts.all();
    const id = (name: string) => all.find((a) => a.name === name)!.id;
    const savings = (await tx.accounts.create({ id: randomUUID(), kind: "ASSET", name: "Savings ARS", subtype: "BANK", currency: "ARS", openedAt: "2026-01-01" })).id;
    await tx.rates.add({ id: randomUUID(), base: "USDC", quote: "ARS", rate: d("1200"), effectiveAt: new Date("2026-03-09T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" });
    return { cash: id(SEEDED.cashArs), bank: id(SEEDED.bankUsdc), salary: id(SEEDED.salary), food: id(SEEDED.food), savings };
  });

  let counter = 0;
  const common = (over: Record<string, unknown> = {}) => ({ idempotencyKey: `key-${++counter}`, effectiveAt: NOON, description: `operation ${counter}`, ...over });
  const commands = {
    opening: (over: Record<string, unknown> = {}) => ({ ...common(), type: "OPENING_BALANCE", accountId: ids.cash, amount: { currency: "ARS", amount: "1000" }, ...over }),
    income: (over: Record<string, unknown> = {}) => ({
      ...common(),
      type: "INCOME",
      assetAccountId: ids.bank,
      incomeLines: [{ accountId: ids.salary, amount: { currency: "USDC", amount: "10" } }],
      ...over,
    }),
    expenseUsdc: (amount: string, over: Record<string, unknown> = {}) => ({
      ...common(),
      type: "EXPENSE",
      assetAccountId: ids.bank,
      lines: [{ accountId: ids.food, amount: { currency: "USDC", amount } }],
      ...over,
    }),
    expenseArs: (amount: string, over: Record<string, unknown> = {}) => ({
      ...common(),
      type: "EXPENSE",
      assetAccountId: ids.cash,
      lines: [{ accountId: ids.food, amount: { currency: "ARS", amount } }],
      ...over,
    }),
    transfer: (over: Record<string, unknown> = {}) => ({ ...common(), type: "TRANSFER", fromAccountId: ids.cash, toAccountId: ids.savings, amount: { currency: "ARS", amount: "100" }, ...over }),
    conversion: (over: Record<string, unknown> = {}) => ({
      ...common(),
      type: "CONVERSION",
      fromAccountId: ids.cash,
      toAccountId: ids.bank,
      from: { currency: "ARS", amount: "12000" },
      to: { currency: "USDC", amount: "10" },
      ...over,
    }),
    adjustment: (over: Record<string, unknown> = {}) => ({ ...common(), type: "ADJUSTMENT", accountId: ids.cash, direction: "INCREASE", amount: { currency: "ARS", amount: "5" }, reason: "found cash", ...over }),
  };

  const post = (command: unknown, actor: Actor = OWNER) => postOperation(world.deps, { ledgerId, actor, command });
  const stats = () =>
    run("read", async (tx) => ({
      entries: (await tx.entries.all()).length,
      lots: await tx.lots.all(),
      consumptions: (await tx.lots.allConsumptions()).length,
      audit: (await tx.audit.all()).length,
      lastSeq: (await tx.ledgers.get())?.lastSeq,
      accounts: (await tx.accounts.all()).length,
    }));
  return { world, ledgerId, ids, run, commands, post, stats };
}

describe("postOperation", () => {
  const cases: Array<[string, (c: Awaited<ReturnType<typeof setup>>["commands"]) => unknown]> = [
    ["OPENING_BALANCE", (c) => c.opening({ amount: { currency: "ARS", amount: "10" } })],
    ["INCOME", (c) => c.income()],
    ["EXPENSE", (c) => c.expenseArs("250")],
    ["TRANSFER", (c) => c.transfer()],
    ["CONVERSION", (c) => c.conversion()],
    ["ADJUSTMENT", (c) => c.adjustment()],
  ];

  it.each(cases)("posts a %s as a balanced entry with one operation and one audit row", async (type, build) => {
    const { post, commands, run, stats } = await setup();
    // fund the cash account first so expenses, transfers and conversions have something to spend
    await post(commands.opening({ amount: { currency: "ARS", amount: "50000" } }));
    const before = await stats();
    const result = await post(build(commands));
    expect(result).toMatchObject({ replayed: false, seq: before.lastSeq! + 1, warnings: [] });
    const { entry, operation } = await run("read", async (tx) => ({ entry: await tx.entries.forOperation(result.operationId), operation: await tx.operations.get(result.operationId) }));
    expect(operation?.type).toBe(type);
    expect(entry?.id).toBe(result.entryId);
    expect(entry?.postings.length).toBeGreaterThanOrEqual(2);
    expect(entry?.postings.reduce((sum, p) => sum.plus(p.functionalAmount), d("0")).isZero()).toBe(true);
    const after = await stats();
    expect(after.entries).toBe(before.entries + 1);
    expect(after.audit).toBe(before.audit + 1);
  });

  it("stores the validated command as the payload and the rule version, and derives the local effective date", async () => {
    const { post, commands, run } = await setup();
    const command = commands.opening({ effectiveAt: "2026-03-10T01:30:00.000Z", externalRef: "bank-123", evidenceRef: "statement.pdf" });
    const { operationId } = await post(command);
    const stored = await run("read", (tx) => tx.operations.get(operationId));
    expect(stored).toMatchObject({ type: "OPENING_BALANCE", ruleVersion: 1, effectiveDate: "2026-03-09", externalRef: "bank-123", evidenceRef: "statement.pdf", createdBy: OWNER.userId });
    expect(stored?.payload).toMatchObject({ type: "OPENING_BALANCE", effectiveAt: "2026-03-10T01:30:00.000Z", amount: { currency: "ARS", amount: "1000" } });
    expect(stored?.payload).not.toHaveProperty("idempotencyKey");
  });

  it("creates a lot for income in USDC and spends it first-in first-out on an expense", async () => {
    const { post, commands, run, ids } = await setup();
    await post(commands.income());
    const [lot] = await run("read", (tx) => tx.lots.all());
    expect(lot).toMatchObject({ accountId: ids.bank, currency: "USDC", voided: false });
    expect([lot?.qtyInitial.toFixed(), lot?.qtyRemaining.toFixed(), lot?.costRemainingFunctional.toFixed()]).toEqual(["10", "10", "12000"]);

    const { entryId } = await post(commands.expenseUsdc("4", { effectiveAt: "2026-03-11T12:00:00.000Z" }));
    const [after] = await run("read", (tx) => tx.lots.all());
    expect([after?.qtyRemaining.toFixed(), after?.costRemainingFunctional.toFixed()]).toEqual(["6", "7200"]);
    const takes = await run("read", (tx) => tx.lots.consumptionsFor(entryId));
    expect(takes.map((t) => [t.lotId, t.qty.toFixed(), t.costFunctional.toFixed()])).toEqual([[lot!.id, "4", "4800"]]);
    const stored = await run("read", async (tx) => (await tx.lots.allConsumptions())[0]);
    const entry = await run("read", (tx) => tx.entries.all().then((all) => all.find((e) => e.id === entryId)));
    expect(entry?.postings.some((p) => p.id === stored?.postingId)).toBe(true);
  });

  it("links a created lot to the posting that carries it", async () => {
    const { post, commands, run } = await setup();
    const { entryId } = await post(commands.income());
    const [lot] = await run("read", (tx) => tx.lots.all());
    const entry = (await run("read", (tx) => tx.entries.all())).find((e) => e.id === entryId);
    expect(entry?.postings.map((p) => p.id)).toContain(lot?.sourcePostingRef);
    expect(await run("read", (tx) => tx.lots.createdBy(entryId))).toEqual([lot?.id]);
  });

  it("creates the FX clearing accounts on the first conversion only", async () => {
    const { post, commands, run, stats } = await setup();
    await post(commands.opening({ amount: { currency: "ARS", amount: "100000" } }));
    const before = await stats();
    await post(commands.conversion());
    const first = await stats();
    const clearing = await run("read", async (tx) => [...(await tx.accounts.systemKeys()).keys()].filter((k) => k.startsWith("FX_CLEARING:")).sort());
    expect(clearing).toEqual(["FX_CLEARING:ARS", "FX_CLEARING:USDC"]);
    expect(first.accounts).toBe(before.accounts + 2);
    await post(commands.conversion({ from: { currency: "ARS", amount: "6000" }, to: { currency: "USDC", amount: "5" } }));
    expect((await stats()).accounts).toBe(first.accounts);
  });

  it("increments the seq by one per operation and keeps a verifiable audit chain", async () => {
    const { post, commands, run, ledgerId } = await setup();
    const a = await post(commands.opening());
    const b = await post(commands.expenseArs("10"));
    const c = await post(commands.adjustment());
    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 3]);
    const audit = await run("read", (tx) => tx.audit.all());
    expect(audit.filter((r) => r.action === "OPERATION_POSTED").map((r) => r.entityId)).toEqual([a.operationId, b.operationId, c.operationId]);
    expect(verifyChain(toChainRows(ledgerId, audit))).toEqual({ ok: true });
  });

  describe("idempotency", () => {
    it("replays the same key and payload without writing anything", async () => {
      const { post, commands, stats } = await setup();
      const command = commands.income();
      const first = await post(command);
      const before = await stats();
      const replay = await post(command);
      expect(replay).toEqual({ operationId: first.operationId, entryId: first.entryId, seq: first.seq, replayed: true, warnings: [] });
      expect(await stats()).toEqual(before);
    });

    it("treats an equal payload spelled differently as the same request", async () => {
      const { post, commands } = await setup();
      const command = commands.expenseArs("250", { idempotencyKey: "same" });
      const accountId = (command.lines as Array<{ accountId: string }>)[0]!.accountId;
      const first = await post(command);
      const replay = await post({ ...command, lines: [{ accountId, amount: { currency: "ARS", amount: "250.00" } }] });
      expect(replay).toMatchObject({ replayed: true, operationId: first.operationId });
    });

    it("conflicts when the key comes back with another amount, and writes nothing", async () => {
      const { post, commands, stats } = await setup();
      await post(commands.opening());
      const original = commands.expenseArs("250", { idempotencyKey: "fixed" });
      await post(original);
      const before = await stats();
      await expect(post({ ...original, lines: [{ accountId: (original.lines as Array<{ accountId: string }>)[0]!.accountId, amount: { currency: "ARS", amount: "251" } }] })).rejects.toBeInstanceOf(IdempotencyConflictError);
      expect(await stats()).toEqual(before);
    });

    it("turns two concurrent identical commands into one operation", async () => {
      const { post, commands, stats } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const command = commands.expenseArs("100", { idempotencyKey: "race" });
      const results = await Promise.all([post(command), post(command)]);
      expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
      expect(results[0]?.operationId).toBe(results[1]?.operationId);
      expect((await stats()).entries).toBe(2);
    });
  });

  describe("guards leave no trace", () => {
    const expectUntouched = async (attempt: () => Promise<unknown>, error: new (...args: never[]) => Error, stats: () => Promise<unknown>) => {
      const before = await stats();
      await expect(attempt()).rejects.toBeInstanceOf(error);
      expect(await stats()).toEqual(before);
    };

    it("refuses a date in a locked period", async () => {
      const { post, commands, run, stats } = await setup();
      await run("write", (tx) => tx.ledgers.update({ lockedThrough: "2026-03-10" }));
      await expectUntouched(() => post(commands.opening()), PeriodLockedError, stats);
    });

    it("refuses an archived ledger", async () => {
      const { post, commands, run, stats } = await setup();
      await run("write", (tx) => tx.ledgers.update({ status: "ARCHIVED" }));
      await expectUntouched(() => post(commands.opening()), LedgerArchivedError, stats);
    });

    it("refuses a closed account, whichever side of the entry it is on", async () => {
      const { post, commands, run, ids, stats } = await setup();
      await run("write", (tx) => tx.accounts.update(ids.food, { status: "CLOSED" }));
      await expectUntouched(() => post(commands.expenseArs("10")), AccountClosedError, stats);
    });

    it("refuses a date before the account was opened", async () => {
      const { post, commands, stats } = await setup();
      await expectUntouched(() => post(commands.opening({ effectiveAt: "2025-12-31T12:00:00.000Z" })), BeforeAccountOpenError, stats);
    });

    it("rejects the whole operation when the rate is stale", async () => {
      const { post, commands, stats } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "100000" } }));
      await expectUntouched(() => post(commands.income({ effectiveAt: "2026-04-30T12:00:00.000Z" })), StaleRateError, stats);
    });

    it("rejects the whole operation when there is no rate at all", async () => {
      const { post, commands, stats } = await setup();
      await expectUntouched(() => post(commands.income({ effectiveAt: "2026-02-01T12:00:00.000Z" })), RateNotFoundError, stats);
    });

    it("rejects invalid input before touching the store", async () => {
      const { post, stats } = await setup();
      await expectUntouched(() => post({ type: "EXPENSE" }), ValidationError, stats);
    });
  });

  describe("who may post", () => {
    it("forbids a VIEWER", async () => {
      const { post, commands, run, stats } = await setup();
      await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
      const before = await stats();
      await expect(post(commands.opening(), { userId: "viewer" })).rejects.toBeInstanceOf(ForbiddenError);
      expect(await stats()).toEqual(before);
    });

    it("lets an EDITOR post", async () => {
      const { post, commands, run } = await setup();
      await run("write", (tx) => tx.members.add("editor", "EDITOR"));
      const result = await post(commands.opening(), { userId: "editor" });
      expect(result.replayed).toBe(false);
      expect((await run("read", (tx) => tx.operations.get(result.operationId)))?.createdBy).toBe("editor");
    });

    it("rejects someone who is not a member, even with a ledger id they made up", async () => {
      const { post, commands } = await setup();
      await expect(post(commands.opening(), { userId: "stranger" })).rejects.toBeInstanceOf(NotAMemberError);
    });
  });

  describe("lot chronology", () => {
    it("rejects lot activity earlier than the account's latest, instead of re-costing history", async () => {
      const { post, commands, run, stats } = await setup();
      await run("write", (tx) => tx.rates.add({ id: randomUUID(), base: "USDC", quote: "ARS", rate: d("1100"), effectiveAt: new Date("2026-02-20T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" }));
      await post(commands.income({ effectiveAt: "2026-03-10T12:00:00.000Z" }));
      const before = await stats();
      await expect(post(commands.income({ effectiveAt: "2026-02-25T12:00:00.000Z" }))).rejects.toBeInstanceOf(OutOfOrderLotActivityError);
      expect(await stats()).toEqual(before);
    });

    it("accepts later activity and equal instants", async () => {
      const { post, commands } = await setup();
      await post(commands.income());
      await expect(post(commands.income())).resolves.toMatchObject({ replayed: false });
      await expect(post(commands.expenseUsdc("1", { effectiveAt: "2026-03-12T12:00:00.000Z" }))).resolves.toMatchObject({ replayed: false });
    });
  });

  describe("possible duplicates", () => {
    it("warns about an earlier operation with the same account, date, amount and description, but still posts", async () => {
      const { post, commands, run } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      const first = await post(commands.expenseArs("50", { description: "Lunch" }));
      expect(first.warnings).toEqual([]);
      const second = await post(commands.expenseArs("50", { description: "  lunch " }));
      expect(second.replayed).toBe(false);
      expect(second.warnings).toEqual([{ operationId: first.operationId, reason: "SAME_ACCOUNT_DATE_AMOUNT_AND_DESCRIPTION" }]);
      expect((await run("read", (tx) => tx.entries.all())).length).toBe(3);
    });

    it("does not warn for a different amount, date or description", async () => {
      const { post, commands } = await setup();
      await post(commands.opening({ amount: { currency: "ARS", amount: "5000" } }));
      await post(commands.expenseArs("50", { description: "Lunch" }));
      expect((await post(commands.expenseArs("51", { description: "Lunch" }))).warnings).toEqual([]);
      expect((await post(commands.expenseArs("50", { description: "Dinner" }))).warnings).toEqual([]);
      expect((await post(commands.expenseArs("50", { description: "Lunch", effectiveAt: "2026-03-11T12:00:00.000Z" }))).warnings).toEqual([]);
    });
  });
});
