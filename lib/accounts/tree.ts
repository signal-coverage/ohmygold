import type { Account, AccountKind } from "./types";

export interface AccountNode {
  account: Account;
  children: AccountNode[];
}

export interface AccountGroup {
  kind: AccountKind;
  nodes: AccountNode[];
}

const KIND_ORDER: readonly AccountKind[] = ["ASSET", "LIABILITY", "INCOME", "EXPENSE", "EQUITY"];

/** The chart as it is read: one group per kind, children inside their parent. Siblings keep the order they came in. */
export function accountGroups(accounts: readonly Account[], { showClosed }: { showClosed: boolean }): AccountGroup[] {
  const ids = new Set(accounts.map((a) => a.id));
  const parentOf = (a: Account) => (a.parentId !== undefined && ids.has(a.parentId) ? a.parentId : undefined);

  // A closed account with an open one inside stays, or the open one would have nowhere to be.
  const nodesUnder = (parentId: string | undefined): AccountNode[] =>
    accounts
      .filter((account) => parentOf(account) === parentId)
      .map((account) => ({ account, children: nodesUnder(account.id) }))
      .filter(({ account, children }) => showClosed || account.status === "OPEN" || children.length > 0);

  const roots = nodesUnder(undefined);
  return KIND_ORDER.map((kind) => ({ kind, nodes: roots.filter((n) => n.account.kind === kind) })).filter((group) => group.nodes.length > 0);
}
