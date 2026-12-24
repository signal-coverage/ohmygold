import type { AccountInfo } from "@/server/application/ports";
import { SYSTEM_KEYS } from "@/server/application/system-keys";

/**
 * The books' own accounts for spending and income, the only system ones that hold something the user spent or earned; the
 * rest only keep the books balanced.
 */
const COUNTED_SYSTEM_KEYS: ReadonlySet<string> = new Set([SYSTEM_KEYS.expenses, SYSTEM_KEYS.income]);

/** Whether what is posted to the account counts as the user's spending or income. */
export function isCategory(account: AccountInfo): boolean {
  if (account.kind !== "INCOME" && account.kind !== "EXPENSE") return false;
  return !account.isSystem || COUNTED_SYSTEM_KEYS.has(account.systemKey ?? "");
}

/** Whether the account holds the user's money. */
export function isMoney(account: AccountInfo): boolean {
  return account.kind === "ASSET" && !account.isSystem;
}
