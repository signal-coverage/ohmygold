import { computeBalances } from "@/server/domain/integrity/balances";
import type { Account, PostedEntry } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import { compareText } from "@/server/domain/reports/types";

/** An account a write would leave short, with its balance before and after it. */
export interface BelowZeroAccount {
  accountId: string;
  name: string;
  currency: string;
  current: string;
  resulting: string;
}

/**
 * The accounts holding money (assets of the user's own, never a liability nor a system account) that `after` leaves below
 * zero and lower than `before` did. Balances are those dated up to `now` and, for each new entry dated later, up to its
 * date. Each account is listed once, with the figures of the earliest of those instants it fails at; by name.
 */
export function accountsGoingBelowZero(input: {
  before: readonly PostedEntry[];
  after: readonly PostedEntry[];
  accounts: readonly Account[];
  now: Date;
}): BelowZeroAccount[] {
  const { before, after, accounts, now } = input;
  const known = new Set(before.map((entry) => entry.id));
  const later = after.filter((entry) => !known.has(entry.id) && entry.effectiveAt.getTime() > now.getTime()).map((entry) => entry.effectiveAt.getTime());
  const instants = [now.getTime(), ...later].sort((a, b) => a - b);
  const holding = accounts.filter((account) => account.kind === "ASSET" && !account.isSystem);

  const found = new Map<string, BelowZeroAccount>();
  for (const instant of instants) {
    const balancesOf = (entries: readonly PostedEntry[]) => computeBalances(entries.filter((entry) => entry.effectiveAt.getTime() <= instant));
    const [was, is] = [balancesOf(before), balancesOf(after)];
    for (const account of holding) {
      if (found.has(account.id)) continue;
      const current = was.get(account.id)?.native ?? d("0");
      const resulting = is.get(account.id)?.native ?? d("0");
      if (!resulting.lessThan(d("0")) || !resulting.lessThan(current)) continue;
      found.set(account.id, { accountId: account.id, name: account.name, currency: account.currency!, current: current.toFixed(), resulting: resulting.toFixed() });
    }
  }
  return [...found.values()].sort((a, b) => compareText(a.name, b.name));
}
