import { randomUUID } from "node:crypto";
import type { CategoryType } from "@/server/application/categories/consts";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { createCategory } from "@/server/application/use-cases/create-category";
import { deleteCategory } from "@/server/application/use-cases/delete-category";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { postOperation } from "@/server/application/use-cases/post-operation";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { d } from "@/server/domain";

/** SHA-256 of nothing in particular. */
export const FILE_HASH = "ab".repeat(32);

/**
 * A ledger with one of everything a copy could get wrong, and its export: nested categories, a closed account, a
 * corrected rate, rates stated in payloads, several incomes at one instant, a transfer and a conversion between foreign
 * currencies, a reversal, a correction of a USDC expense, and movements filed under categories of every type, one of
 * them deleted since its only movement was reversed.
 */
export async function setupRichLedger() {
  const base = await setupPostingWorld();
  const { post, commands, world, ledgerId, run, ids } = base;
  const [wallet, usd, closed, bakery] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await run("write", async (tx) => {
    await tx.accounts.create({ id: wallet, kind: "ASSET", name: "Wallet", subtype: "WALLET", currency: "USDC", openedAt: "2026-01-01" });
    await tx.accounts.create({ id: usd, kind: "ASSET", name: "Bank USD", subtype: "BANK", currency: "USD", openedAt: "2026-01-01" });
    await tx.accounts.create({ id: closed, kind: "ASSET", name: "Old account", subtype: "BANK", currency: "ARS", openedAt: "2026-01-01" });
    await tx.accounts.create({ id: bakery, kind: "EXPENSE", name: "A bakery", subtype: "FOOD", parentId: ids.food, openedAt: "2026-02-01" });
    const [first] = await tx.rates.all();
    await tx.rates.add({ id: randomUUID(), base: "USDC", quote: "ARS", rate: d("1201.5"), effectiveAt: new Date("2026-03-09T01:00:00.000Z"), source: "MANUAL", sourceType: "MANUAL", supersedesId: first!.id });
  });
  const usdc = (amount: string) => ({ currency: "USDC", amount });
  const at = (time: string) => ({ effectiveAt: `2026-03-10T${time}:00.000Z` });
  const category = async (type: CategoryType, name: string) => (await createCategory(world.deps, { ledgerId, actor: OWNER, type, name, icon: "other", colour: "neutral" })).id;
  const [food, trips, pay, saving, exchange] = [await category("EXPENSE", "Comida"), await category("EXPENSE", "Viajes"), await category("INCOME", "Sueldo"), await category("TRANSFER", "Ahorro"), await category("CONVERSION", "Cambios")];
  const file = (command: unknown, categoryId: string) => postOperation(world.deps, { ledgerId, actor: OWNER, command, categoryId, confirmed: true });

  await post(commands.opening({ ...at("09:00"), amount: { currency: "ARS", amount: "50000" } }));
  await file(commands.transfer({ ...at("09:10"), toAccountId: closed }), saving);
  await file(commands.transfer({ ...at("09:20"), fromAccountId: closed }), saving);
  await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: closed });
  await file(commands.income({ ...at("09:30"), externalRef: "PAY-1", evidenceRef: "0xabc" }), pay);
  for (const [amount, rate] of [["1", "1000"], ["2", "1100.5"], ["3", "1300"], ["4", "1400"], ["5", "1500.25"], ["6", "1600"]] as const) {
    await file(commands.income({ ...at("10:00"), incomeLines: [{ accountId: ids.salary, amount: usdc(amount) }], rateOverrides: [{ base: "USDC", quote: "ARS", rate, reason: "payslip" }] }), pay);
  }
  await file(commands.transfer({ ...at("11:00"), fromAccountId: ids.bank, toAccountId: wallet, amount: usdc("18.5") }), saving);
  await file(commands.expenseUsdc("9.5", { ...at("11:30"), assetAccountId: wallet, lines: [{ accountId: bakery, amount: usdc("9.5") }] }), food);
  await file(commands.conversion({ ...at("11:40") }), exchange);
  await file(commands.conversion({ ...at("11:50"), fromAccountId: wallet, toAccountId: usd, from: usdc("4"), to: { currency: "USD", amount: "3.99" } }), exchange);
  const undone = await file(commands.expenseUsdc("3"), trips);
  await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: undone.operationId, idempotencyKey: "undo", reason: "never happened", confirmed: true });
  await deleteCategory(world.deps, { ledgerId, actor: OWNER, categoryId: trips });
  const wrong = await file(commands.expenseUsdc("2.5", { effectiveAt: "2026-03-10T15:00:00.000Z" }), food);
  world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
  await correctOperation(world.deps, { ledgerId, actor: OWNER, operationId: wrong.operationId, reason: "typo", replacement: commands.expenseUsdc("2.75", { effectiveAt: "2026-03-10T15:00:00.000Z" }), confirmed: true });
  await post(commands.adjustment({ effectiveAt: "2026-03-11T14:00:00.000Z" }));
  world.clock.set(new Date("2026-03-20T15:00:00.000Z"));

  const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
  return { ...base, data };
}
