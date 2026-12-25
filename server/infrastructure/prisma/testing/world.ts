import { randomUUID } from "node:crypto";
import type { Actor } from "@/server/application/ports";
import { defaultCategories } from "@/server/application/testing/default-categories";
import { manualClock } from "@/server/application/testing/deps";
import { createAccount } from "@/server/application/use-cases/create-account";
import { createLedger } from "@/server/application/use-cases/create-ledger";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { postOperation } from "@/server/application/use-cases/post-operation";
import type { Db } from "@/server/db/client";
import { d } from "@/server/domain";
import { createUnitOfWork } from "@/server/infrastructure/prisma/unit-of-work";

export const OWNER: Actor = { userId: "u1" };
export const NOON = "2026-03-10T12:00:00.000Z";

/** The use cases wired to the real store as the application role, with a clock the test moves by hand. */
export function realDeps(db: Db, now = new Date("2026-03-10T15:00:00.000Z")) {
  const clock = manualClock(now);
  const deps: UseCaseDeps = { uow: createUnitOfWork(db, { assumeRole: "ohmygold_app" }), clock, ids: { newId: randomUUID } };
  return { deps, clock };
}

/** An income or expense account, which only the store still makes: `createAccount` refuses both, and books made before categories hold them. */
export async function openResultAccount(deps: UseCaseDeps, ledgerId: string, actor: Actor, account: { kind: "INCOME" | "EXPENSE"; name: string; subtype: string; parentId?: string }) {
  const id = randomUUID();
  await deps.uow.run({ ledgerId, actor, mode: "write" }, (tx) => tx.accounts.create({ id, openedAt: "2026-01-01", ...account }));
  return id;
}

/** A rate put straight into the store: no use case adds one any more, but a ledger can hold them and its workbook carries them. */
export async function storeRate(deps: UseCaseDeps, ledgerId: string, actor: Actor, { base, quote, rate }: { base: string; quote: string; rate: string }) {
  await deps.uow.run({ ledgerId, actor, mode: "write" }, (tx) =>
    tx.rates.add({ id: randomUUID(), base, quote, rate: d(rate), effectiveAt: new Date("2026-03-09T00:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL" }),
  );
}

/** A ledger created through `createLedger` (ARS), with USDC accounts, ARS cash, salary and food, and a USDC/ARS rate of 1200. */
export async function bootstrapLedger(deps: UseCaseDeps, actor: Actor = OWNER) {
  const ledgerId = randomUUID();
  await createLedger(deps, { ledgerId, name: "End to end", functionalCurrency: "ARS", actor });
  const open = async (name: string, subtype: string, currency: string) =>
    (await createAccount(deps, { ledgerId, actor, kind: "ASSET", name, subtype, currency, openedAt: "2026-01-01" })).accountId;
  const ids = {
    bank: await open("Bank USDC", "BANK", "USDC"),
    wallet: await open("Wallet USDC", "WALLET", "USDC"),
    cash: await open("Cash ARS", "CASH", "ARS"),
    salary: await openResultAccount(deps, ledgerId, actor, { kind: "INCOME", name: "Salary", subtype: "SALARY" }),
    food: await openResultAccount(deps, ledgerId, actor, { kind: "EXPENSE", name: "Food", subtype: "FOOD" }),
  };
  await storeRate(deps, ledgerId, actor, { base: "USDC", quote: "ARS", rate: "1200" });

  let counter = 0;
  const common = (over: Record<string, unknown>) => ({ idempotencyKey: `key-${randomUUID()}`, effectiveAt: NOON, description: `operation ${++counter}`, ...over });
  const commands = {
    income: (amount: string, over: Record<string, unknown> = {}) =>
      common({ type: "INCOME", assetAccountId: ids.bank, incomeLines: [{ accountId: ids.salary, amount: { currency: "USDC", amount } }], ...over }),
    expense: (amount: string, over: Record<string, unknown> = {}) =>
      common({ type: "EXPENSE", assetAccountId: ids.bank, lines: [{ accountId: ids.food, amount: { currency: "USDC", amount } }], ...over }),
    transfer: (amount: string, over: Record<string, unknown> = {}) =>
      common({ type: "TRANSFER", fromAccountId: ids.bank, toAccountId: ids.wallet, amount: { currency: "USDC", amount }, ...over }),
    sellUsdc: (usdc: string, ars: string, over: Record<string, unknown> = {}) =>
      common({ type: "CONVERSION", fromAccountId: ids.bank, toAccountId: ids.cash, from: { currency: "USDC", amount: usdc }, to: { currency: "ARS", amount: ars }, ...over }),
  };
  const filed = defaultCategories(deps.uow, ledgerId, actor);
  /** Posts `command` under a category of its type, when the type takes one. */
  const post = async (command: unknown) => postOperation(deps, { ledgerId, actor, command, ...(await filed(command)) });
  return { ledgerId, actor, ids, commands, post };
}

export const WRITE_TABLES = ["exchange_rate", "account", "operation", "journal_entry", "posting", "balance_assertion", "audit_log"] as const;
