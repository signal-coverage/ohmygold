import type { PostedEntry } from "@/server/domain/ledger/types";
import { d } from "@/server/domain/money/decimal";
import { nativeBalances } from "@/server/domain/reports/balances";
import { visibleEntries } from "@/server/domain/reports/scope";
import type { ReportAccount } from "@/server/domain/reports/types";

export interface NetWorthLine {
  accountId: string;
  name: string;
  kind: "ASSET" | "LIABILITY";
  /** In the currency of the account, debit positive (a liability is negative). */
  balance: string;
}

export interface CurrencyNetWorth {
  currency: string;
  lines: NetWorthLine[];
  total: string;
}

export interface NetWorthReport {
  asOf: string;
  currencies: CurrencyNetWorth[];
}

export interface NetWorthInput {
  accounts: readonly ReportAccount[];
  entries: readonly PostedEntry[];
  asOf: Date;
  /** Every currency code of the ledger, in the order to list them. */
  order: readonly string[];
}

/** Net worth = non-system ASSET and LIABILITY balances, each currency on its own: nothing is converted or added across. */
export function netWorth({ accounts, entries, asOf, order }: NetWorthInput): NetWorthReport {
  const system = new Set(accounts.filter((a) => a.isSystem).map((a) => a.id));
  const lines = new Map<string, NetWorthLine[]>();

  for (const b of nativeBalances(visibleEntries(entries, new Map(), { asOf }), accounts)) {
    if ((b.kind !== "ASSET" && b.kind !== "LIABILITY") || system.has(b.accountId)) continue;
    if (b.currency === undefined || d(b.native).isZero()) continue;
    const line = { accountId: b.accountId, name: b.name, kind: b.kind, balance: b.native };
    lines.set(b.currency, [...(lines.get(b.currency) ?? []), line]);
  }

  return {
    asOf: asOf.toISOString(),
    currencies: [...lines]
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([currency, held]) => ({ currency, lines: held, total: held.reduce((sum, l) => sum.plus(l.balance), d("0")).toFixed() })),
  };
}
