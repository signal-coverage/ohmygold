import { randomUUID } from "node:crypto";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { closeAccount } from "@/server/application/use-cases/close-account";
import { correctOperation } from "@/server/application/use-cases/correct-operation";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { reverseOperation } from "@/server/application/use-cases/reverse-operation";
import { d } from "@/server/domain";

/** SHA-256 of nothing in particular. */
export const FILE_HASH = "ab".repeat(32);

/**
 * A ledger with one of everything a copy could get wrong, and its export: nested categories, a closed account, a
 * corrected rate, table and explicit rates, lots acquired at one instant with different costs and spent in part, a
 * transfer of lots, a conversion between foreign currencies, a reversal, and a correction of a USDC expense.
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

  await post(commands.opening({ ...at("09:00"), amount: { currency: "ARS", amount: "50000" } }));
  await post(commands.transfer({ ...at("09:10"), toAccountId: closed }));
  await post(commands.transfer({ ...at("09:20"), fromAccountId: closed }));
  await closeAccount(world.deps, { ledgerId, actor: OWNER, accountId: closed });
  await post(commands.income({ ...at("09:30"), externalRef: "PAY-1", evidenceRef: "0xabc" }));
  for (const [amount, rate] of [["1", "1000"], ["2", "1100.5"], ["3", "1300"], ["4", "1400"], ["5", "1500.25"], ["6", "1600"]] as const) {
    await post(commands.income({ ...at("10:00"), incomeLines: [{ accountId: ids.salary, amount: usdc(amount) }], rateOverrides: [{ base: "USDC", quote: "ARS", rate, reason: "payslip" }] }));
  }
  await post(commands.transfer({ ...at("11:00"), fromAccountId: ids.bank, toAccountId: wallet, amount: usdc("18.5"), fee: { amount: usdc("0.25"), expenseAccountId: ids.food } }));
  await post(commands.expenseUsdc("9.5", { ...at("11:30"), assetAccountId: wallet, lines: [{ accountId: bakery, amount: usdc("9.5") }] }));
  await post(commands.conversion({ ...at("11:40") }));
  await post(commands.conversion({ ...at("11:50"), fromAccountId: wallet, toAccountId: usd, from: usdc("4"), to: { currency: "USD", amount: "3.99" } }));
  const undone = await post(commands.expenseUsdc("3"));
  await reverseOperation(world.deps, { ledgerId, actor: OWNER, operationId: undone.operationId, idempotencyKey: "undo", reason: "never happened" });
  const wrong = await post(commands.expenseUsdc("2.5", { effectiveAt: "2026-03-10T15:00:00.000Z" }));
  world.clock.set(new Date("2026-03-11T15:00:00.000Z"));
  await correctOperation(world.deps, { ledgerId, actor: OWNER, operationId: wrong.operationId, reason: "typo", replacement: commands.expenseUsdc("2.75", { effectiveAt: "2026-03-10T15:00:00.000Z" }) });
  await post(commands.adjustment({ effectiveAt: "2026-03-11T14:00:00.000Z" }));
  world.clock.set(new Date("2026-03-20T15:00:00.000Z"));

  const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
  return { ...base, data };
}
