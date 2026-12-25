import { CATEGORY_TYPES, isCategoryType } from "@/server/application/categories/consts";
import { OWNER } from "@/server/application/testing/fixtures";
import { setupPostingWorld } from "@/server/application/testing/posting-world";
import { FILE_HASH } from "@/server/application/testing/rich-ledger";
import { exportLedger } from "@/server/application/use-cases/export-ledger";
import { previewImport } from "@/server/application/use-cases/preview-import";
import type { AccountRow, CategoryRow, OperationRow, WorkbookData } from "@/server/application/workbook/model";
import { SYSTEM_ACCOUNT_OPENED_AT, fxClearingSpec } from "@/server/application/system-keys";
import { RULE_VERSION } from "@/server/domain";

/**
 * A valid workbook with `count` operations, one a minute: USDC salaries, ARS purchases of USDC, USDC expenses,
 * transfers and reversals, each movement under a category of its type. Its Journal comes from the in-memory import.
 */
export async function largeWorkbook(count: number): Promise<WorkbookData> {
  const { world, ledgerId } = await setupPostingWorld();
  const { data } = await exportLedger(world.deps, { ledgerId, actor: OWNER });
  const key = (name: string) => data.accounts.find((a) => a.name === name)!.key;
  const [cash, savings, bank, salary, food] = [key("Cash ARS"), key("Savings ARS"), key("Bank USDC"), key("Salary"), key("Food")];
  const start = Date.parse("2026-03-01T12:00:00.000Z");
  const usdc = (amount: string) => ({ currency: "USDC", amount });
  const ars = (amount: string) => ({ currency: "ARS", amount });
  const rate = (n: number) => ({ rateOverrides: [{ base: "USDC", quote: "ARS", rate: `${1000 + (n % 97)}.${10 + (n % 89)}`, reason: "bank rate" }] });

  const categories = CATEGORY_TYPES.map((type, i): CategoryRow => ({ at: { sheet: "Categories", row: i + 2 }, key: `CAT-${type}`, type, name: `Any ${type}`, icon: "other", colour: "neutral", status: "ACTIVE" }));

  const operations = Array.from({ length: count }, (_, i): OperationRow => {
    const effectiveAt = new Date(start + i * 60_000).toISOString();
    const head = { effectiveAt, description: `operation ${i + 1}` };
    const at = { sheet: "Operations" as const, row: i + 2 };
    const post = (payload: Record<string, unknown> & { type: OperationRow["type"] }): OperationRow => ({
      at,
      key: `OP-${i + 1}`,
      type: payload.type,
      ...head,
      ruleVersion: RULE_VERSION,
      ...(isCategoryType(payload.type) && { category: `CAT-${payload.type}` }),
      payload: { ...payload, ...head },
    });
    if (i === 0) return post({ type: "OPENING_BALANCE", accountId: cash, amount: ars("900000000") });
    switch (i % 8) {
      case 1:
      case 4:
        return post({ type: "INCOME", assetAccountId: bank, incomeLines: [{ accountId: salary, amount: usdc(`${20 + (i % 7)}.123456`) }], ...rate(i) });
      case 2:
        return post({ type: "CONVERSION", fromAccountId: cash, toAccountId: bank, from: ars("12345.67"), to: usdc("10.5") });
      case 3:
      case 5:
        return post({ type: "EXPENSE", assetAccountId: bank, lines: [{ accountId: food, amount: usdc("23.9") }], ...rate(i) });
      case 6:
        return post({ type: "TRANSFER", fromAccountId: cash, toAccountId: savings, amount: ars("100.01") });
      case 7:
        // Undoes the expense two rows above.
        return { at, key: `OP-${i + 1}`, type: "REVERSAL", ...head, reverses: `OP-${i - 1}`, ruleVersion: RULE_VERSION, payload: { type: "REVERSAL", reversesOperationId: `OP-${i - 1}`, reason: head.description, effectiveAt } };
      default:
        return post({ type: "EXPENSE", assetAccountId: cash, lines: [{ accountId: food, amount: ars("55.5") }] });
    }
  });

  const clearing = ["ARS", "USDC"].map((code, i): AccountRow => {
    const { key: systemKey, name, kind, subtype, currency } = fxClearingSpec(code);
    return { at: { sheet: "Accounts", row: data.accounts.length + i + 2 }, key: `FX-${code}`, name, kind, subtype, ...(currency !== undefined && { currency }), openedAt: SYSTEM_ACCOUNT_OPENED_AT, status: "OPEN", systemKey };
  });
  const unchecked = { ...data, accounts: [...data.accounts, ...clearing], categories, operations, journal: [] };
  const { issues, balances } = await previewImport(world.deps, { actor: OWNER, data: unchecked, fileHash: FILE_HASH, name: "Large" });
  if (balances.length === 0) throw new Error(`the synthetic workbook is wrong: ${JSON.stringify(issues)}`);
  return { ...unchecked, journal: balances.map((b, i) => ({ at: { sheet: "Journal", row: i + 2 }, ...b })) };
}
