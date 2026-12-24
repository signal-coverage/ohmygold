import type { SelectOption } from "@/components/ui/Select";
import type { Account, AccountKind } from "./types";

/** Whether it is one of the books' own accounts, never one a person chooses: every system account is. */
export function isBookkeeping(account: Account): boolean {
  return account.isSystem;
}

const isOpen = (account: Account) => account.status === "OPEN";

/** The open accounts of the user that hold money, of those kinds. */
export function holdingAccounts(accounts: readonly Account[], kinds: readonly AccountKind[]): Account[] {
  return accounts.filter((a) => isOpen(a) && !a.isSystem && kinds.includes(a.kind));
}

export function categoriesOf(accounts: readonly Account[], kind: "INCOME" | "EXPENSE"): Account[] {
  return accounts.filter((a) => isOpen(a) && a.kind === kind && !isBookkeeping(a));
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
