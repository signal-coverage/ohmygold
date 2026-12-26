import { type AuditRow, verifyChain } from "@/server/domain/audit/chain";
import { computeBalances } from "@/server/domain/integrity/balances";
import type { Account, PostedEntry, PostedPosting } from "@/server/domain/ledger/types";
import { Decimal, d } from "@/server/domain/money/decimal";
import { figureText } from "@/server/domain/money/number-format";

export type IntegrityCode =
  | "CURRENCY_NOT_NETTED"
  | "ACCOUNT_CURRENCY_MISMATCH"
  | "CROSS_LEDGER_REFERENCE"
  | "REVERSAL_NOT_MIRROR"
  | "SEQ_GAP"
  | "CLOSED_ACCOUNT_NONZERO"
  | "ASSERTION_MISMATCH"
  | "AUDIT_CHAIN_BROKEN";

export interface IntegrityFinding {
  code: IntegrityCode;
  entryId?: string;
  accountId?: string;
  message: string;
}

export interface IntegritySnapshot {
  ledgerId: string;
  accounts: readonly Account[];
  entries: readonly PostedEntry[];
  assertions: readonly { accountId: string; asOf: Date; nativeAmount: Decimal }[];
  audit?: readonly AuditRow[];
}

/** Read-only verification of the ledger invariants (spec section 9). An empty result means clean. */
export function checkIntegrity(s: IntegritySnapshot): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const add = (f: IntegrityFinding) => findings.push(f);
  const accounts = new Map(s.accounts.map((a) => [a.id, a]));
  const entriesById = new Map(s.entries.map((e) => [e.id, e]));

  for (const entry of s.entries) {
    if (entry.ledgerId !== s.ledgerId) {
      add({ code: "CROSS_LEDGER_REFERENCE", entryId: entry.id, message: `El asiento ${entry.id} pertenece al libro ${entry.ledgerId}` });
    }
    checkBalance(entry, add);
    for (const posting of entry.postings) checkPosting(entry, posting, accounts, s, add);
    if (entry.kind === "REVERSAL") checkMirror(entry, entriesById.get(entry.reversesEntryId ?? ""), add);
  }

  [...s.entries]
    .map((e) => e.seq)
    .sort((a, b) => a - b)
    .forEach((seq, index) => {
      if (seq !== index + 1) add({ code: "SEQ_GAP", message: `Se esperaba el asiento número ${index + 1} y se encontró el ${seq}` });
    });

  const holding = accountsHolding(s.entries);
  for (const account of s.accounts) {
    if (account.status === "CLOSED" && holding.has(account.id)) {
      add({ code: "CLOSED_ACCOUNT_NONZERO", accountId: account.id, message: `La cuenta cerrada ${account.id} todavía tiene saldo` });
    }
  }

  for (const assertion of s.assertions) {
    const derived = computeBalances(s.entries.filter((e) => e.effectiveAt.getTime() <= assertion.asOf.getTime()))
      .get(assertion.accountId)?.native ?? d("0");
    if (!derived.equals(assertion.nativeAmount)) {
      add({
        code: "ASSERTION_MISMATCH",
        accountId: assertion.accountId,
        message: `Se declaró ${assertion.nativeAmount.toFixed()} y la contabilidad da ${derived.toFixed()} al ${assertion.asOf.toISOString()}`,
      });
    }
  }

  if (s.audit && !verifyChain(s.audit).ok) {
    add({ code: "AUDIT_CHAIN_BROKEN", message: "La cadena de hashes de auditoría no se verifica" });
  }
  return findings;
}

const figure = (value: Decimal) => figureText(value.toFixed());

/** The accounts with something left in any currency. Each currency is judged on its own, as closing an account does. */
function accountsHolding(entries: readonly PostedEntry[]): ReadonlySet<string> {
  const totals = new Map<string, { accountId: string; total: Decimal }>();
  for (const { accountId, currency, amount } of entries.flatMap((e) => e.postings)) {
    const key = JSON.stringify([accountId, currency.code]);
    totals.set(key, { accountId, total: amount.plus(totals.get(key)?.total ?? d("0")) });
  }
  return new Set([...totals.values()].filter((t) => !t.total.isZero()).map((t) => t.accountId));
}

function checkBalance(entry: PostedEntry, add: (f: IntegrityFinding) => void): void {
  const native = new Map<string, Decimal>();
  for (const p of entry.postings) native.set(p.currency.code, (native.get(p.currency.code) ?? d("0")).plus(p.amount));
  for (const [code, net] of native) {
    if (!net.isZero()) add({ code: "CURRENCY_NOT_NETTED", entryId: entry.id, message: `El asiento ${entry.id} tiene un neto de ${figure(net)} ${code}` });
  }
}

function checkPosting(
  entry: PostedEntry,
  posting: PostedPosting,
  accounts: ReadonlyMap<string, Account>,
  s: IntegritySnapshot,
  add: (f: IntegrityFinding) => void,
): void {
  const account = accounts.get(posting.accountId);
  if (!account || account.ledgerId !== s.ledgerId) {
    add({ code: "CROSS_LEDGER_REFERENCE", entryId: entry.id, accountId: posting.accountId, message: `El movimiento ${posting.id} usa la cuenta ${posting.accountId}, que no es de este libro` });
  } else if ((account.kind === "ASSET" || account.kind === "LIABILITY") && account.currency !== posting.currency.code) {
    add({ code: "ACCOUNT_CURRENCY_MISMATCH", entryId: entry.id, accountId: account.id, message: `La cuenta ${account.id} es en ${account.currency} y el movimiento en ${posting.currency.code}` });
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
        p.amount.plus(o.amount).isZero()
      );
    });
  if (!mirrors) add({ code: "REVERSAL_NOT_MIRROR", entryId: entry.id, message: `La anulación ${entry.id} no es el reflejo exacto de ${entry.reversesEntryId}` });
}
