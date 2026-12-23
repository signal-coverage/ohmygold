import { accountLabel } from "@/lib/accounts/options";
import type { Account } from "@/lib/accounts/types";
import type { BalanceLine, BalanceRow } from "./types";

const HELD = ["ASSET", "LIABILITY"] as const;
const isZero = (amount: string) => !/[1-9]/.test(amount);

/**
 * The accounts that hold money, by kind. The rest is left out: a category has no balance of its own to read here, and
 * the accounts of the posting rules only make the books square.
 */
export function balanceGroups(lines: readonly BalanceLine[], accounts: readonly Account[]): { kind: (typeof HELD)[number]; rows: BalanceRow[] }[] {
  const rows = lines.flatMap((line): BalanceRow[] => {
    const account = accounts.find((a) => a.id === line.accountId);
    if (account === undefined || account.isSystem || line.currency === undefined) return [];
    if (account.status === "CLOSED" && isZero(line.native) && isZero(line.functional)) return [];
    return [{ ...line, currency: line.currency, label: accountLabel(account, accounts) }];
  });
  return HELD.map((kind) => ({ kind, rows: rows.filter((row) => row.kind === kind) })).filter((group) => group.rows.length > 0);
}
