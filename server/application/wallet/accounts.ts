import type { AccountInfo } from "@/server/application/ports";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { holdsCategory } from "@/server/domain";

/** Whether what is posted to the account counts as the user's spending or income, as in the income and expense report. */
export function isCategory(account: AccountInfo): boolean {
  return (account.kind === "INCOME" || account.kind === "EXPENSE") && holdsCategory(account);
}

/** Whether it is the books' own account that the wallet posts that kind of movement to. */
export function isBooksAccount(account: AccountInfo, kind: "EXPENSE" | "INCOME"): boolean {
  return account.systemKey === (kind === "EXPENSE" ? SYSTEM_KEYS.expenses : SYSTEM_KEYS.income);
}

/** Whether the account holds the user's money. */
export function isMoney(account: AccountInfo): boolean {
  return account.kind === "ASSET" && !account.isSystem;
}
