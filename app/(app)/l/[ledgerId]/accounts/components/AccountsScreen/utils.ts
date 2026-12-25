import type { Account } from "@/lib/accounts/types";

/** The books' own income and expense accounts hold no money, so the screen that says where it is leaves them out. */
export function withoutResultAccounts(accounts: readonly Account[]): Account[] {
  return accounts.filter((a) => !(a.isSystem && (a.kind === "INCOME" || a.kind === "EXPENSE")));
}
