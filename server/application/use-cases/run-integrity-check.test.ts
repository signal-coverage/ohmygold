import { describe, expect, it } from "vitest";
import { NotAMemberError } from "@/server/application/errors";
import type { LedgerScope, RunOptions, UnitOfWork } from "@/server/application/ports";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { archiveLedger } from "@/server/application/use-cases/archive-ledger";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { declareBalanceAssertion } from "@/server/application/use-cases/declare-balance-assertion";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { runIntegrityCheck } from "@/server/application/use-cases/run-integrity-check";

/** Opening cash, a USDC salary, a purchase of 10 USDC for ARS 12000, then a USDC expense. */
async function setup() {
  const base = await setupPostingWorld();
  const { post, commands, world, ledgerId } = base;
  await post(commands.opening({ amount: { currency: "ARS", amount: "50000" } }));
  // Distinct instants: lots acquired at the same instant tie in FIFO order, which would make which lot an expense eats arbitrary.
  await post(commands.income({ effectiveAt: "2026-03-10T10:00:00.000Z" }));
  const conversion = await post(commands.conversion({ effectiveAt: "2026-03-10T11:00:00.000Z" }));
  const expense = await post(commands.expenseUsdc("3"));
  const check = (actor = OWNER) => runIntegrityCheck(world.deps, { ledgerId, actor });
  type Data = NonNullable<ReturnType<typeof world.state.ledgers.get>>;
  const tamper = (change: (data: Data) => Partial<Data>) => {
    const data = world.state.ledgers.get(ledgerId)!;
    world.state.ledgers.set(ledgerId, { ...data, ...change(data) });
  };
  return { ...base, conversion, expense, check, tamper };
}

describe("runIntegrityCheck", () => {
  it("finds nothing wrong in a ledger with several operations, a reversal and a correction", async () => {
    const { check, conversion, expense, post, commands, world, ledgerId } = await setup();
    await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: conversion.operationId, idempotencyKey: "undo-conversion", reason: "wrong account" });
    await correctOperation(world.deps, { ledgerId, actor: OWNER, operationId: expense.operationId, reason: "wrong amount", replacement: commands.expenseUsdc("4") });
    await post(commands.transfer());
    const result = await check();
    expect(result.findings).toEqual([]);
    expect(result.checkedEntries).toBe(8);
  });

  it("reports the audit chain head so a caller can pin what it verified", async () => {
    const { check, run } = await setup();
    const head = await run("read", (tx) => tx.audit.head());
    expect((await check()).auditHead).toEqual({ seq: head?.seq, hash: head?.hash });
  });

  it("is clean on a ledger with no operations yet", async () => {
    const { world, ledgerId } = await setupPostingWorld();
    await expect(runIntegrityCheck(world.deps, { ledgerId, actor: OWNER })).resolves.toMatchObject({ findings: [], checkedEntries: 0 });
  });

  it("flags a lot that was drawn down without a consumption", async () => {
    const { check, tamper } = await setup();
    tamper((data) => ({ lots: data.lots.map((l) => (l.voided ? l : { ...l, qtyRemaining: l.qtyRemaining.minus("1") })) }));
    expect((await check()).findings.map((f) => f.code)).toContain("LOT_CONSUMPTION_MISMATCH");
  });

  it("flags an entry whose postings no longer balance", async () => {
    const { check, tamper } = await setup();
    tamper((data) => ({
      entries: data.entries.map((e, i) => (i === 0 ? { ...e, postings: e.postings.map((p, j) => (j === 0 ? { ...p, functionalAmount: p.functionalAmount.plus("1") } : p)) } : e)),
    }));
    expect((await check()).findings.map((f) => f.code)).toContain("ENTRY_NOT_BALANCED");
  });

  it("flags a tampered audit row", async () => {
    const { check, tamper } = await setup();
    tamper((data) => ({ audit: data.audit.map((r, i) => (i === 1 ? { ...r, action: "FORGED" } : r)) }));
    expect((await check()).findings.map((f) => f.code)).toContain("AUDIT_CHAIN_BROKEN");
  });

  it("compares a declared balance with the books", async () => {
    const { check, world, ledgerId, ids } = await setup();
    const declare = (nativeAmount: string) =>
      declareBalanceAssertion(world.deps, { ledgerId, actor: OWNER, accountId: ids.cash, asOf: new Date("2026-03-10T23:00:00.000Z"), nativeAmount });
    await declare("38000"); // 50000 opening - 12000 spent on USDC
    expect((await check()).findings).toEqual([]);
    await declare("38001");
    const found = (await check()).findings.filter((f) => f.code === "ASSERTION_MISMATCH");
    expect(found.map((f) => f.accountId)).toEqual([ids.cash]);
  });

  it("lets any member read it, and rejects someone who is not a member", async () => {
    const { check, run } = await setup();
    await run("write", (tx) => tx.members.add("viewer", "VIEWER"));
    await expect(check({ userId: "viewer" })).resolves.toMatchObject({ findings: [] });
    await expect(check({ userId: "stranger" })).rejects.toBeInstanceOf(NotAMemberError);
  });

  it("still checks an archived ledger", async () => {
    const { check, world, ledgerId } = await setup();
    await archiveLedger(world.deps, { ledgerId, actor: OWNER });
    await expect(check()).resolves.toMatchObject({ findings: [] });
  });

  it("runs as one consistent read: snapshot isolation, nothing written", async () => {
    const { world, ledgerId, stats } = await setup();
    const scopes: { scope: LedgerScope; opts: RunOptions | undefined }[] = [];
    const spy: UnitOfWork = { listLedgers: (actor) => world.unitOfWork.listLedgers(actor), run: (scope, fn, opts) => (scopes.push({ scope, opts }), world.unitOfWork.run(scope, fn, opts)) };
    const before = await stats();
    await runIntegrityCheck({ ...world.deps, uow: spy }, { ledgerId, actor: OWNER });
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.scope.mode).toBe("read");
    expect(scopes[0]?.opts).toEqual({ isolation: "REPEATABLE_READ_READ_ONLY" });
    expect(await stats()).toEqual(before);
  });

  it("rejects a ledger that does not exist as a non-membership", async () => {
    const { world } = await setup();
    await expect(runIntegrityCheck(world.deps, { ledgerId: "00000000-0000-4000-8000-000000000000", actor: OWNER })).rejects.toBeInstanceOf(NotAMemberError);
  });
});
