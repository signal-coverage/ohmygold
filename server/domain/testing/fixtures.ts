import type { Account, PostedEntry } from "@/server/domain/ledger/types";
import { type Lot, newLot } from "@/server/domain/lots/lots";
import { type Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import { RateNotFoundError, type RateSnapshot } from "@/server/domain/rates/rates";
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
    account("wallet-usdc-2", "ASSET", "USDC"),
    account("card-ars", "LIABILITY", "ARS"),
    account("income-salary", "INCOME"),
    account("expense-food", "EXPENSE"),
    account("expense-fees", "EXPENSE"),
    account("expense-taxes", "EXPENSE"),
    account("sys-opening", "EQUITY", undefined, true),
    account("sys-fx-gain", "INCOME", undefined, true),
    account("sys-fx-loss", "EXPENSE", undefined, true),
    account("sys-rounding", "EXPENSE", undefined, true),
    account("sys-unreconciled", "EXPENSE", undefined, true),
    account("sys-fxclr-usdc", "ASSET", "USDC", true),
    account("sys-fxclr-usd", "ASSET", "USD", true),
    account("sys-fxclr-ars", "ASSET", "ARS", true),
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

/**
 * A PostingContext for tests. `rates` maps "BASE/QUOTE" to a rate string; every lookup is recorded in
 * `rateCalls` so tests can assert that no rate was needed.
 */
export function makeContext(opts: { rates?: Record<string, string>; lots?: readonly Lot[]; effectiveAt?: Date; idPrefix?: string; balances?: Record<string, string> } = {}): {
  ctx: PostingContext;
  rateCalls: string[];
} {
  const rates = opts.rates ?? { "USDC/ARS": "1200", "USD/ARS": "1250" };
  const effectiveAt = opts.effectiveAt ?? at("2026-03-10T12:00:00Z");
  const rateCalls: string[] = [];
  let counter = 0;
  const accounts = makeAccounts();
  const lots = opts.lots ?? [];
  // Native balances: explicit when given (missing = 0); otherwise every non-functional asset account holds its own lots.
  const balances = new Map<string, Decimal>();
  if (opts.balances) {
    for (const [id, value] of Object.entries(opts.balances)) balances.set(id, d(value));
  } else {
    for (const account of accounts.values()) {
      if (account.kind !== "ASSET" || account.isSystem || !account.currency || account.currency === ARS.code) continue;
      const held = lots.filter((l) => l.accountId === account.id && !l.voided).reduce((sum, l) => sum.plus(l.qtyRemaining), d("0"));
      balances.set(account.id, held);
    }
  }
  const ctx: PostingContext = {
    functional: ARS,
    currencies: new Map([ARS, USD, USDC, BTC].map((c) => [c.code, c])),
    accounts,
    balances,
    system: {
      openingBalances: "sys-opening",
      realizedFxGain: "sys-fx-gain",
      realizedFxLoss: "sys-fx-loss",
      rounding: "sys-rounding",
      unreconciledDifference: "sys-unreconciled",
      fees: "expense-fees",
      fxClearing: (code) => `sys-fxclr-${code.toLowerCase()}`,
    },
    lots,
    effectiveAt,
    newId: () => `${opts.idPrefix ?? "id"}-${++counter}`,
    resolveRate: ({ base, quote }) => {
      const key = `${base}/${quote}`;
      rateCalls.push(key);
      const rate = rates[key];
      if (rate === undefined) {
        throw new RateNotFoundError({ base, quote, at: effectiveAt, source: "TEST", maxAgeMs: 0 });
      }
      const snapshot: RateSnapshot = { rate: d(rate), source: "TEST", rateId: `rate-${key}`, effectiveAt, origin: "TABLE" };
      return snapshot;
    },
  };
  return { ctx, rateCalls };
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
