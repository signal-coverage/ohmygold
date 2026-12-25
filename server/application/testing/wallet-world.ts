import { randomUUID } from "node:crypto";
import type { CategoryType } from "@/server/application/categories/consts";
import type { Actor, LedgerTx } from "@/server/application/ports";
import { testWorld } from "@/server/application/testing/deps";
import { OWNER } from "@/server/application/testing/fixtures";
import { createCategory } from "@/server/application/use-cases/create-category";
import { createStarterWallet } from "@/server/application/use-cases/create-starter-wallet";
import { getWalletMovements } from "@/server/application/use-cases/get-wallet-movements";
import { getWalletOverview } from "@/server/application/use-cases/get-wallet-overview";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { recordWalletMovement } from "@/server/application/use-cases/record-wallet-movement";
import { removeWalletMovement } from "@/server/application/use-cases/remove-wallet-movement";

const CATEGORIES: readonly (readonly [name: string, type: CategoryType])[] = [
  ...["Comida", "Transporte", "Servicios", "Salud", "Hogar", "Ocio", "Otros"].map((name) => [name, "EXPENSE"] as const),
  ...["Sueldo", "Otros ingresos"].map((name) => [name, "INCOME"] as const),
  ["Transferencias", "TRANSFER"],
  ["Cambios", "CONVERSION"],
];

/**
 * A starter wallet (ARS functional, owner u1) with a manual clock at 2026-03-10T15:00Z, plus some categories of its
 * own. For the wallet's use-case tests.
 */
export async function setupWalletWorld() {
  const world = testWorld();
  const { ledgerId } = await createStarterWallet(world.deps, { actor: OWNER });
  const run = <T>(mode: "read" | "write", fn: (tx: LedgerTx) => Promise<T>) => world.unitOfWork.run({ ledgerId, actor: OWNER, mode }, fn);
  const ids = new Map((await run("read", (tx) => tx.accounts.info())).map((a) => [a.name, a.id]));

  const categories = new Map<string, string>();
  for (const [name, type] of CATEGORIES) {
    categories.set(name, (await createCategory(world.deps, { ledgerId, actor: OWNER, type, name, icon: "other", colour: "neutral" })).id);
  }

  /** The id of one of the accounts the wallet starts with, system ones included. */
  const id = (name: string): string => {
    const found = ids.get(name);
    if (found === undefined) throw new Error(`the starter wallet has no account "${name}"`);
    return found;
  };
  /** The id of one of the categories made above. */
  const category = (name: string): string => {
    const found = categories.get(name);
    if (found === undefined) throw new Error(`the wallet world has no category "${name}"`);
    return found;
  };
  /** Posts `command` under its `categoryId`, if any; it only needs an idempotency key when the test cares which one. */
  const post = ({ categoryId, ...command }: Record<string, unknown>) =>
    postOperation(world.deps, { ledgerId, actor: OWNER, command: { idempotencyKey: randomUUID(), ...command }, ...(categoryId !== undefined && { categoryId: categoryId as string }) });

  /** Records a wallet movement; like `post`, it only needs a key when the test cares which one. */
  const record = (movement: Record<string, unknown>, actor: Actor = OWNER) =>
    recordWalletMovement(world.deps, { ledgerId, actor, movement: { idempotencyKey: randomUUID(), ...movement } });
  const remove = (operationId: string, idempotencyKey: string = randomUUID(), actor: Actor = OWNER) =>
    removeWalletMovement(world.deps, { ledgerId, actor, operationId, idempotencyKey });
  const overview = () => getWalletOverview(world.deps, { ledgerId, actor: OWNER });
  const movements = async () => (await getWalletMovements(world.deps, { ledgerId, actor: OWNER })).items;
  /** The ledger's last entry number: unchanged means nothing was written to the books. */
  const seqCount = async () => (await run("read", (tx) => tx.ledgers.get()))!.lastSeq;

  return { world, ledgerId, id, category, post, run, record, remove, overview, movements, seqCount };
}

export type WalletWorld = Awaited<ReturnType<typeof setupWalletWorld>>;

const money = (currency: string, amount: string) => ({ currency, amount });

/**
 * Valid commands on the starter wallet, each with the `categoryId` it is filed under, which `post` passes beside the
 * command. Dollar operations state their own rate, since the wallet has no rate table.
 */
export function walletCommands({ id, category: categoryId }: WalletWorld) {
  const dollarRate = (rate: string) => ({ rateOverrides: [{ base: "USD", quote: "ARS", rate, reason: "test rate" }] });
  return {
    opening: (account: string, amount: string, over: Record<string, unknown> = {}) => ({
      type: "OPENING_BALANCE",
      accountId: id(account),
      amount: money("ARS", amount),
      effectiveAt: "2000-01-01T00:00:00.000Z",
      description: "Saldo inicial",
      ...over,
    }),
    openingUsd: (amount: string, cost: string) => ({
      type: "OPENING_BALANCE",
      accountId: id("Dólares"),
      amount: money("USD", amount),
      cost: { kind: "EXPLICIT", functional: money("ARS", cost) },
      effectiveAt: "2000-01-01T00:00:00.000Z",
      description: "Saldo inicial en dólares",
    }),
    expense: (amount: string, category: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "EXPENSE",
      assetAccountId: id("Banco"),
      lines: [{ accountId: id("Gastos"), amount: money("ARS", amount) }],
      categoryId: categoryId(category),
      effectiveAt: `${date}T12:00:00.000Z`,
      description: category,
      ...over,
    }),
    expenseUsd: (amount: string, category: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "EXPENSE",
      assetAccountId: id("Dólares"),
      lines: [{ accountId: id("Gastos"), amount: money("USD", amount) }],
      categoryId: categoryId(category),
      effectiveAt: `${date}T12:00:00.000Z`,
      description: category,
      ...dollarRate("1000"),
      ...over,
    }),
    income: (amount: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "INCOME",
      assetAccountId: id("Banco"),
      incomeLines: [{ accountId: id("Ingresos"), amount: money("ARS", amount) }],
      categoryId: categoryId("Sueldo"),
      effectiveAt: `${date}T12:00:00.000Z`,
      description: "Sueldo",
      ...over,
    }),
    transfer: (amount: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "TRANSFER",
      fromAccountId: id("Banco"),
      toAccountId: id("Efectivo"),
      categoryId: categoryId("Transferencias"),
      amount: money("ARS", amount),
      effectiveAt: `${date}T12:00:00.000Z`,
      description: "Movimiento entre cuentas",
      ...over,
    }),
    buyUsd: (pesos: string, dollars: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "CONVERSION",
      fromAccountId: id("Banco"),
      toAccountId: id("Dólares"),
      from: money("ARS", pesos),
      to: money("USD", dollars),
      categoryId: categoryId("Cambios"),
      effectiveAt: `${date}T12:00:00.000Z`,
      description: "Movimiento entre cuentas",
      ...over,
    }),
    adjustment: (direction: "INCREASE" | "DECREASE", amount: string, date: string, over: Record<string, unknown> = {}) => ({
      type: "ADJUSTMENT",
      accountId: id("Banco"),
      direction,
      amount: money("ARS", amount),
      reason: "counted again",
      effectiveAt: `${date}T12:00:00.000Z`,
      description: "Ajuste",
      ...over,
    }),
  };
}
