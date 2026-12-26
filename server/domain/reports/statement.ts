import { d } from "@/server/domain/money/decimal";
import type { PostedEntry } from "@/server/domain/ledger/types";
import { dateOf } from "@/server/domain/time/local-date";
import type { ReportAccount } from "@/server/domain/reports/types";

export interface StatementLine {
  /** Date of the entry. */
  date: string;
  entryId: string;
  operationId: string;
  seq: number;
  kind: "POSTING" | "REVERSAL";
  description: string;
  type: string;
  /** Debit positive, in the account's currency. */
  amount: string;
  /** The balance after this line. */
  running: string;
}

export interface AccountStatement {
  accountId: string;
  currency?: string;
  opening: string;
  lines: StatementLine[];
  closing: string;
}

export interface StatementInput {
  entries: readonly PostedEntry[];
  operations: ReadonlyMap<string, { description: string; type: string }>;
  account: ReportAccount;
  /** Local dates `YYYY-MM-DD`, inclusive. `from` opens the statement with the balance carried from before it. */
  from?: string;
  to?: string;
}

/** Every posting on one account, which holds a single currency, in `seq` order with its running balance. Reversal pairs are both listed (R10). */
export function accountStatement(input: StatementInput): AccountStatement {
  const dated = input.entries.map((entry) => ({ entry, date: dateOf(entry.effectiveAt) }));
  let balance = d("0");

  // The opening balance is everything dated before `from`, whatever order it was recorded in (a backdated entry has a later seq).
  if (input.from !== undefined) {
    for (const { entry, date } of dated) {
      if (date >= input.from) continue;
      for (const p of entry.postings) {
        if (p.accountId === input.account.id) balance = balance.plus(p.amount);
      }
    }
  }
  const opening = balance.toFixed();

  const lines: StatementLine[] = [];
  const inRange = dated
    .filter(({ date }) => (input.from === undefined || date >= input.from) && (input.to === undefined || date <= input.to))
    .sort((a, b) => a.entry.seq - b.entry.seq);
  for (const { entry, date } of inRange) {
    const operation = input.operations.get(entry.operationId);
    for (const p of entry.postings) {
      if (p.accountId !== input.account.id) continue;
      balance = balance.plus(p.amount);
      lines.push({
        date,
        entryId: entry.id,
        operationId: entry.operationId,
        seq: entry.seq,
        kind: entry.kind,
        description: operation?.description ?? "",
        type: operation?.type ?? "",
        amount: p.amount.toFixed(),
        running: balance.toFixed(),
      });
    }
  }

  return {
    accountId: input.account.id,
    ...(input.account.currency !== undefined && { currency: input.account.currency }),
    opening,
    lines,
    closing: balance.toFixed(),
  };
}
