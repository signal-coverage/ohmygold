import { randomUUID } from "node:crypto";
import type { Actor } from "@/server/application/ports";
import { manualClock } from "@/server/application/testing/deps";
import { addExchangeRate } from "@/server/application/use-cases/add-exchange-rate";
import { createAccount } from "@/server/application/use-cases/create-account";
import { createLedger } from "@/server/application/use-cases/create-ledger";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { postOperation } from "@/server/application/use-cases/post-operation";
import type { Db } from "@/server/db/client";
import { createUnitOfWork } from "@/server/infrastructure/prisma/unit-of-work";

export const OWNER: Actor = { userId: "u1" };
export const TIMEZONE = "America/Argentina/Buenos_Aires";
export const NOON = "2026-03-10T12:00:00.000Z";

/** The use cases wired to the real store as the application role, with a clock the test moves by hand. */
export function realDeps(db: Db, now = new Date("2026-03-10T15:00:00.000Z")) {
  const clock = manualClock(now);
  const deps: UseCaseDeps = { uow: createUnitOfWork(db, { assumeRole: "ohmygold_app" }), clock, ids: { newId: randomUUID } };
  return { deps, clock };
}

/** A ledger created through `createLedger` (ARS), with USDC accounts, ARS cash, salary and food, and a USDC/ARS rate of 1200. */
export async function bootstrapLedger(deps: UseCaseDeps, actor: Actor = OWNER) {
  const ledgerId = randomUUID();
  await createLedger(deps, { ledgerId, name: "End to end", functionalCurrency: "ARS", timezone: TIMEZONE, actor });
  const open = async (kind: "ASSET" | "INCOME" | "EXPENSE", name: string, subtype: string, currency?: string) =>
    (await createAccount(deps, { ledgerId, actor, kind, name, subtype, openedAt: "2026-01-01", ...(currency !== undefined && { currency }) })).accountId;
  const ids = {
    bank: await open("ASSET", "Bank USDC", "BANK", "USDC"),
    wallet: await open("ASSET", "Wallet USDC", "WALLET", "USDC"),
    cash: await open("ASSET", "Cash ARS", "CASH", "ARS"),
    salary: await open("INCOME", "Salary", "SALARY"),
    food: await open("EXPENSE", "Food", "FOOD"),
  };
  await addExchangeRate(deps, {
    ledgerId,
    actor,
    base: "USDC",
    quote: "ARS",
    rate: "1200",
    effectiveAt: new Date("2026-03-09T00:00:00.000Z"),
    source: "MANUAL",
    sourceType: "MANUAL",
  });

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
  const post = (command: unknown) => postOperation(deps, { ledgerId, actor, command });
  return { ledgerId, actor, ids, commands, post };
}

export const WRITE_TABLES = ["exchange_rate", "account", "operation", "journal_entry", "posting", "lot", "lot_consumption", "balance_assertion", "audit_log"] as const;
