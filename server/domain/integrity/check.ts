import { type AuditRow, verifyChain } from "@/server/domain/audit/chain";
import { computeBalances } from "@/server/domain/integrity/balances";
import type { Account, PostedEntry, PostedPosting } from "@/server/domain/ledger/types";
import type { Lot } from "@/server/domain/lots/lots";
import { Decimal, d, roundHalfEven } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import { bookIdentity, bookIdentityHolds } from "@/server/domain/reports/book-identity";

export type IntegrityCode =
  | "ENTRY_NOT_BALANCED"
  | "CURRENCY_NOT_NETTED"
  | "RATE_MISMATCH"
  | "ACCOUNT_CURRENCY_MISMATCH"
  | "CROSS_LEDGER_REFERENCE"
  | "REVERSAL_NOT_MIRROR"
  | "SEQ_GAP"
  | "CLOSED_ACCOUNT_NONZERO"
  | "ASSERTION_MISMATCH"
  | "CURRENCY_INVARIANT"
  | "LOT_BALANCE_MISMATCH"
  | "LOT_CONSUMPTION_MISMATCH"
  | "AUDIT_CHAIN_BROKEN"
  | "NET_WORTH_BRIDGE_MISMATCH";

export interface IntegrityFinding {
  code: IntegrityCode;
  entryId?: string;
  accountId?: string;
  message: string;
}

export interface IntegritySnapshot {
  ledgerId: string;
  functional: Currency;
  accounts: readonly Account[];
  entries: readonly PostedEntry[];
  assertions: readonly { accountId: string; asOf: Date; nativeAmount: Decimal }[];
  audit?: readonly AuditRow[];
  /** Current lots; when given, each foreign asset account's open lots must reconcile with its balances. */
  lots?: readonly Lot[];
  /**
   * Every stored lot consumption and the entry that made it; when given (with `lots`), each live lot's drawdown must equal what
   * was consumed from it. Consumptions of a reversed entry are ignored: its reversal restored the lots in place.
   */
  consumptions?: readonly { lotId: string; entryId: string; qty: Decimal; costFunctional: Decimal }[];
}

/** Read-only verification of the ledger invariants (spec section 9). An empty result means clean. */
export function checkIntegrity(s: IntegritySnapshot): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const add = (f: IntegrityFinding) => findings.push(f);
  const accounts = new Map(s.accounts.map((a) => [a.id, a]));
  const entriesById = new Map(s.entries.map((e) => [e.id, e]));
  const minorUnit = new Decimal(10).pow(-s.functional.scale);

  for (const entry of s.entries) {
    if (entry.ledgerId !== s.ledgerId) {
      add({ code: "CROSS_LEDGER_REFERENCE", entryId: entry.id, message: `Entry ${entry.id} belongs to ledger ${entry.ledgerId}` });
    }
    checkBalance(entry, s.functional, add);
    for (const posting of entry.postings) checkPosting(entry, posting, accounts, s, minorUnit, add);
    if (entry.kind === "REVERSAL") checkMirror(entry, entriesById.get(entry.reversesEntryId ?? ""), add);
  }

  [...s.entries]
    .map((e) => e.seq)
    .sort((a, b) => a - b)
    .forEach((seq, index) => {
      if (seq !== index + 1) add({ code: "SEQ_GAP", message: `Expected entry seq ${index + 1} but found ${seq}` });
    });

  // Net worth bridge, book side (decision 6): over the whole history, book = income - expenses + realized FX + equity and opening.
  const identity = bookIdentity(s.entries, s.accounts);
  if (!bookIdentityHolds(identity)) {
    add({
      code: "NET_WORTH_BRIDGE_MISMATCH",
      message: `Book net worth ${identity.book.toString()} differs from income - expenses + realized FX + equity (${identity.income.minus(identity.expenses).plus(identity.realizedFx).plus(identity.equityAndOpening).toString()})`,
    });
  }

  const balances = computeBalances(s.entries);
  for (const account of s.accounts) {
    const balance = balances.get(account.id);
    const leftover = balance && (!balance.native.isZero() || !balance.functional.isZero());
    if (account.status === "CLOSED" && leftover) {
      add({ code: "CLOSED_ACCOUNT_NONZERO", accountId: account.id, message: `Closed account ${account.id} still has a balance` });
    }
  }

  for (const assertion of s.assertions) {
    const derived = computeBalances(s.entries.filter((e) => e.effectiveAt.getTime() <= assertion.asOf.getTime()))
      .get(assertion.accountId)?.native ?? d("0");
    if (!derived.equals(assertion.nativeAmount)) {
      add({
        code: "ASSERTION_MISMATCH",
        accountId: assertion.accountId,
        message: `Declared ${assertion.nativeAmount.toString()} but derived ${derived.toString()} as of ${assertion.asOf.toISOString()}`,
      });
    }
  }

  checkCurrencyInvariant(s, balances, add);
  if (s.lots) checkLots(s, s.lots, balances, add);
  if (s.lots && s.consumptions) checkConsumptions(s, s.lots, s.consumptions, add);

  if (s.audit && !verifyChain(s.audit).ok) {
    add({ code: "AUDIT_CHAIN_BROKEN", message: "The audit hash chain does not verify" });
  }
  return findings;
}

function checkBalance(entry: PostedEntry, functional: Currency, add: (f: IntegrityFinding) => void): void {
  const functionalSum = entry.postings.reduce((sum, p) => sum.plus(p.functionalAmount), d("0"));
  if (!functionalSum.isZero()) {
    add({ code: "ENTRY_NOT_BALANCED", entryId: entry.id, message: `Entry ${entry.id} sums to ${functionalSum.toString()} in functional currency` });
  }
  const native = new Map<string, Decimal>();
  for (const p of entry.postings) {
    if (p.currency.code !== functional.code) native.set(p.currency.code, (native.get(p.currency.code) ?? d("0")).plus(p.amount));
  }
  for (const [code, net] of native) {
    if (!net.isZero()) add({ code: "CURRENCY_NOT_NETTED", entryId: entry.id, message: `Entry ${entry.id} nets ${net.toString()} ${code}` });
  }
}

function checkPosting(
  entry: PostedEntry,
  posting: PostedPosting,
  accounts: ReadonlyMap<string, Account>,
  s: IntegritySnapshot,
  minorUnit: Decimal,
  add: (f: IntegrityFinding) => void,
): void {
  const account = accounts.get(posting.accountId);
  if (!account || account.ledgerId !== s.ledgerId) {
    add({ code: "CROSS_LEDGER_REFERENCE", entryId: entry.id, accountId: posting.accountId, message: `Posting ${posting.id} references account ${posting.accountId} outside this ledger` });
  } else if ((account.kind === "ASSET" || account.kind === "LIABILITY") && account.currency !== posting.currency.code) {
    add({ code: "ACCOUNT_CURRENCY_MISMATCH", entryId: entry.id, accountId: account.id, message: `Account ${account.id} holds ${account.currency}, posting is ${posting.currency.code}` });
  }

  const inFunctional = posting.currency.code === s.functional.code;
  const expected = inFunctional ? posting.amount : roundHalfEven(posting.amount.times(posting.rate.rate), s.functional.scale);
  const tolerance = inFunctional ? d("0") : minorUnit;
  if (posting.functionalAmount.minus(expected).abs().greaterThan(tolerance)) {
    add({ code: "RATE_MISMATCH", entryId: entry.id, accountId: posting.accountId, message: `Posting ${posting.id}: functional ${posting.functionalAmount.toString()} differs from ${expected.toString()}` });
  }
}

function checkMirror(entry: PostedEntry, original: PostedEntry | undefined, add: (f: IntegrityFinding) => void): void {
  const mirrors =
    original !== undefined &&
    original.postings.length === entry.postings.length &&
    entry.postings.every((p, i) => {
      const o = original.postings[i];
      return (
        p.accountId === o.accountId &&
        p.currency.code === o.currency.code &&
        p.amount.plus(o.amount).isZero() &&
        p.functionalAmount.plus(o.functionalAmount).isZero() &&
        p.rate.rate.equals(o.rate.rate) &&
        p.rate.source === o.rate.source
      );
    });
  if (!mirrors) add({ code: "REVERSAL_NOT_MIRROR", entryId: entry.id, message: `Reversal ${entry.id} is not an exact mirror of ${entry.reversesEntryId}` });
}

/** A non-system asset account in a non-functional currency: the only accounts that hold lots (R20). */
function holdsLots(account: Account, functional: Currency): boolean {
  return account.kind === "ASSET" && !account.isSystem && !!account.currency && account.currency !== functional.code;
}

/** R20, per account: zero native balance implies zero functional balance. */
function checkCurrencyInvariant(
  s: IntegritySnapshot,
  balances: ReturnType<typeof computeBalances>,
  add: (f: IntegrityFinding) => void,
): void {
  for (const account of s.accounts) {
    if (!holdsLots(account, s.functional)) continue;
    const balance = balances.get(account.id);
    if (balance && balance.native.isZero() && !balance.functional.isZero()) {
      add({
        code: "CURRENCY_INVARIANT",
        accountId: account.id,
        message: `Account ${account.id} has a zero native balance but ${balance.functional.toString()} functional value left`,
      });
    }
  }
}

/** Per account: open lot quantity equals the native balance and open lot cost equals the functional balance. */
function checkLots(
  s: IntegritySnapshot,
  lots: readonly Lot[],
  balances: ReturnType<typeof computeBalances>,
  add: (f: IntegrityFinding) => void,
): void {
  const accounts = new Map(s.accounts.map((a) => [a.id, a]));
  const open = new Map<string, { qty: Decimal; cost: Decimal }>();
  for (const lot of lots) {
    if (lot.voided) continue;
    const holder = accounts.get(lot.accountId);
    if (holder && holder.currency !== lot.currency) {
      add({ code: "LOT_BALANCE_MISMATCH", accountId: lot.accountId, message: `Lot ${lot.id} is in ${lot.currency}, but account ${lot.accountId} holds ${holder.currency}` });
    }
    const t = open.get(lot.accountId) ?? { qty: d("0"), cost: d("0") };
    open.set(lot.accountId, { qty: t.qty.plus(lot.qtyRemaining), cost: t.cost.plus(lot.costRemainingFunctional) });
  }
  for (const [accountId, t] of open) {
    const account = accounts.get(accountId);
    if ((!account || !holdsLots(account, s.functional)) && (!t.qty.isZero() || !t.cost.isZero())) {
      add({ code: "LOT_BALANCE_MISMATCH", accountId, message: `Open lots sit in account ${accountId}, which cannot hold lots` });
    }
  }
  for (const account of s.accounts) {
    if (!holdsLots(account, s.functional)) continue;
    const balance = balances.get(account.id) ?? { native: d("0"), functional: d("0") };
    const t = open.get(account.id) ?? { qty: d("0"), cost: d("0") };
    if (!t.qty.equals(balance.native) || !t.cost.equals(balance.functional)) {
      add({
        code: "LOT_BALANCE_MISMATCH",
        accountId: account.id,
        message: `Account ${account.id}: lots hold ${t.qty.toString()} at cost ${t.cost.toString()}, balances are ${balance.native.toString()} and ${balance.functional.toString()}`,
      });
    }
  }
}

/** Per live lot: `qtyInitial - qtyRemaining` and the cost drawn down equal the quantity consumed from it by entries still in force (cost is covered by the account-level lot check: a lot keeps no exact initial cost). */
function checkConsumptions(
  s: IntegritySnapshot,
  lots: readonly Lot[],
  consumptions: NonNullable<IntegritySnapshot["consumptions"]>,
  add: (f: IntegrityFinding) => void,
): void {
  const reversed = new Set(s.entries.filter((e) => e.kind === "REVERSAL" && e.reversesEntryId).map((e) => e.reversesEntryId));
  const byLot = new Map<string, Decimal>();
  for (const c of consumptions) {
    if (reversed.has(c.entryId)) continue;
    byLot.set(c.lotId, (byLot.get(c.lotId) ?? d("0")).plus(c.qty));
  }
  const liveLots = new Map(lots.filter((l) => !l.voided).map((l) => [l.id, l]));
  const knownLots = new Set(lots.map((l) => l.id));
  for (const lot of liveLots.values()) {
    const taken = byLot.get(lot.id) ?? d("0");
    const qtyDrawn = lot.qtyInitial.minus(lot.qtyRemaining);
    if (!qtyDrawn.equals(taken)) {
      add({ code: "LOT_CONSUMPTION_MISMATCH", accountId: lot.accountId, message: `Lot ${lot.id}: ${qtyDrawn.toString()} drawn down but ${taken.toString()} consumed` });
    }
  }
  for (const lotId of byLot.keys()) {
    if (!knownLots.has(lotId)) add({ code: "LOT_CONSUMPTION_MISMATCH", message: `A consumption points at lot ${lotId}, which does not exist` });
  }
}
