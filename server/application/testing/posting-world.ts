import { randomUUID } from "node:crypto";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { defaultCategories } from "@/server/application/testing/default-categories";
import { testWorld } from "@/server/application/testing/deps";
import { OWNER, SEEDED } from "@/server/application/testing/fixtures";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { d } from "@/server/domain";

/**
 * A seeded ledger (ARS functional, owner u1) with one extra ARS account, a USDC/ARS rate of 1200 effective
 * 2026-03-09, a manual clock at 2026-03-10T15:00Z, and builders for valid commands. For use-case tests.
 */
export const NOON = "2026-03-10T12:00:00.000Z";

export async function setupPostingWorld() {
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

  const filed = defaultCategories(world.unitOfWork, ledgerId, OWNER);
  /**
   * Posts `command` under `categoryId`, or else under a category of its type when the type takes one. It is confirmed
   * unless said otherwise: going below zero is no concern of most tests.
   */
  const post = async (command: unknown, actor: Actor = OWNER, categoryId?: string, confirmed = true) =>
    postOperation(world.deps, { ledgerId, actor, command, confirmed, ...(categoryId !== undefined ? { categoryId } : await filed(command)) });
  const stats = () =>
    run("read", async (tx) => ({
      entries: (await tx.entries.all()).length,
      audit: (await tx.audit.all()).length,
      lastSeq: (await tx.ledgers.get())?.lastSeq,
      accounts: (await tx.accounts.all()).length,
    }));
  return { world, ledgerId, ids, run, commands, post, stats };
}
