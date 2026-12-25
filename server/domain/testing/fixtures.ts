import type { Account, PostedEntry } from "@/server/domain/ledger/types";
import { type Lot, newLot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { PlannedEntry, PostingContext } from "@/server/domain/rules/types";

export const ARS: Currency = { code: "ARS", kind: "FIAT", scale: 2 };
export const USD: Currency = { code: "USD", kind: "FIAT", scale: 2 };
export const USDC: Currency = { code: "USDC", kind: "CRYPTO", scale: 6 };
export const BTC: Currency = { code: "BTC", kind: "CRYPTO", scale: 8 };

export const LEDGER_ID = "L1";

export const at = (iso: string): Date => new Date(iso);

function account(id: string, kind: Account["kind"], currency?: string, isSystem = false): Account {
  return { id, ledgerId: LEDGER_ID, kind, name: id, currency, status: "OPEN", openedAt: "2026-01-01", isSystem };
}

/** One account per role used across the domain tests. Functional currency in tests is ARS. */
export function makeAccounts(): Map<string, Account> {
  const list: Account[] = [
    account("bank-ars", "ASSET", "ARS"),
    account("wallet-ars", "ASSET", "ARS"),
    account("bank-usdc", "ASSET", "USDC"),
    account("bank-usd", "ASSET", "USD"),
    account("bank-btc", "ASSET", "BTC"),
    account("wallet-btc", "ASSET", "BTC"),
    account("wallet-usdc-2", "ASSET", "USDC"),
    account("card-ars", "LIABILITY", "ARS"),
    account("income-salary", "INCOME"),
    account("expense-food", "EXPENSE"),
    account("expense-taxes", "EXPENSE"),
    account("sys-opening", "EQUITY", undefined, true),
    account("sys-unreconciled", "EXPENSE", undefined, true),
    account("sys-fxclr-usdc", "ASSET", "USDC", true),
    account("sys-fxclr-usd", "ASSET", "USD", true),
    account("sys-fxclr-ars", "ASSET", "ARS", true),
    account("sys-fxclr-btc", "ASSET", "BTC", true),
  ];
  return new Map(list.map((a) => [a.id, a]));
}

/** A lot held by `accountId`; its currency is the account's currency. `cost` is the whole functional cost. */
export function makeLot(o: { id: string; accountId: string; qty: string; cost: string; when: string; currency?: string }): Lot {
  const account = makeAccounts().get(o.accountId);
  const currency = o.currency ?? account?.currency;
  if (!currency) throw new Error(`makeLot: account ${o.accountId} has no currency`);
  return newLot({ id: o.id, accountId: o.accountId, currency, acquiredAt: at(o.when), qty: d(o.qty), costFunctional: d(o.cost), sourcePostingRef: "p" });
}

/** A PostingContext for tests. */
export function makeContext(opts: { effectiveAt?: Date } = {}): PostingContext {
  return {
    currencies: new Map([ARS, USD, USDC, BTC].map((c) => [c.code, c])),
    accounts: makeAccounts(),
    system: {
      openingBalances: "sys-opening",
      unreconciledDifference: "sys-unreconciled",
      fxClearing: (code) => `sys-fxclr-${code.toLowerCase()}`,
    },
    effectiveAt: opts.effectiveAt ?? at("2026-03-10T12:00:00Z"),
  };
}

/** Turns a planned entry into a posted entry, as the persistence layer will. */
export function postEntry(
  planned: PlannedEntry,
  opts: { id: string; seq: number; effectiveAt: Date; operationId?: string; kind?: "POSTING" | "REVERSAL"; reversesEntryId?: string },
): PostedEntry {
  return {
    id: opts.id,
    ledgerId: LEDGER_ID,
    operationId: opts.operationId ?? `op-${opts.id}`,
    seq: opts.seq,
    effectiveAt: opts.effectiveAt,
    kind: opts.kind ?? "POSTING",
    reversesEntryId: opts.reversesEntryId,
    postings: planned.postings.map((p, i) => ({ ...p, id: `${opts.id}-p${i}` })),
  };
}
