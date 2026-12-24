import type { SelectOption } from "@/components/ui/Select";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import type { Account, AccountKind } from "./types";

/** The system accounts that hold what a person spends and earns: what it was for is a category beside the movement. */
const HOLDS_A_CATEGORY: ReadonlySet<string | undefined> = new Set([SYSTEM_KEYS.expenses, SYSTEM_KEYS.income]);

/** Whether it is one of the books' own accounts, whose postings say nothing of what a person recorded. */
export function isBookkeeping(account: Account): boolean {
  return account.isSystem && !HOLDS_A_CATEGORY.has(account.systemKey);
}

const isOpen = (account: Account) => account.status === "OPEN";

/** The open accounts of the user that hold money, of those kinds. */
export function holdingAccounts(accounts: readonly Account[], kinds: readonly AccountKind[]): Account[] {
  return accounts.filter((a) => isOpen(a) && !a.isSystem && kinds.includes(a.kind));
}

/** "Bank / Savings (ARS)": two accounts may share a name under different parents. */
export function accountLabel(account: Account, all: readonly Account[]): string {
  const names = [account.name];
  const seen = new Set([account.id]);
  let parent = all.find((a) => a.id === account.parentId);
  while (parent !== undefined && !seen.has(parent.id)) {
    seen.add(parent.id);
    names.unshift(parent.name);
    const { parentId } = parent;
    parent = all.find((a) => a.id === parentId);
  }
  return `${names.join(" / ")}${account.currency === undefined ? "" : ` (${account.currency})`}`;
}

export function accountOptions(offered: readonly Account[], all: readonly Account[]): SelectOption[] {
  return offered.map((account) => ({ value: account.id, label: accountLabel(account, all) }));
}
