import type { AccountInfo } from "@/server/application/ports";
import { SYSTEM_KEYS } from "@/server/application/system-keys";

/**
 * The books' own accounts for spending and income, the only ones that hold something the user spent or earned: what it was
 * for is the movement's category. The other system accounts only keep the books balanced.
 */
const COUNTED_SYSTEM_KEYS: ReadonlySet<string> = new Set([SYSTEM_KEYS.expenses, SYSTEM_KEYS.income]);

/** Whether what is posted to the account counts as the user's spending or income. */
export function isCategory(account: AccountInfo): boolean {
  return COUNTED_SYSTEM_KEYS.has(account.systemKey ?? "");
}

/** Whether the account holds the user's money. */
export function isMoney(account: AccountInfo): boolean {
  return account.kind === "ASSET" && !account.isSystem;
}
