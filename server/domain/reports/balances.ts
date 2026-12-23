import { computeBalances } from "@/server/domain/integrity/balances";
import type { AccountKind, PostedEntry } from "@/server/domain/ledger/types";
import { KIND_ORDER, compareText, type ReportAccount } from "@/server/domain/reports/types";

export interface BalanceLine {
  accountId: string;
  name: string;
  kind: AccountKind;
  currency?: string;
  /** Native balance, debit positive. */
  native: string;
  /** Functional balance at the rates the postings carry, debit positive. */
  functional: string;
}

/**
 * One line per account that has postings, zero balances included (a reversed pair shows as zero, R10).
 * Ordered by kind, then name, then id. The caller chooses which entries count (see `visibleEntries`).
 */
export function nativeBalances(entries: readonly PostedEntry[], accounts: readonly ReportAccount[]): BalanceLine[] {
  const balances = computeBalances(entries);
  return accounts
    .filter((a) => balances.has(a.id))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareText(a.name, b.name) || compareText(a.id, b.id))
    .map((a) => {
      const b = balances.get(a.id)!;
      return { accountId: a.id, name: a.name, kind: a.kind, ...(a.currency !== undefined && { currency: a.currency }), native: b.native.toFixed(), functional: b.functional.toFixed() };
    });
}
