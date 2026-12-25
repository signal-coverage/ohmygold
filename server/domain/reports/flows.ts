import { type Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { AccountKind, PostedEntry } from "@/server/domain/ledger/types";
import { dateOf } from "@/server/domain/time/local-date";
import { KIND_ORDER, compareText, type ReportAccount } from "@/server/domain/reports/types";

/** Where balance adjustments are posted: money that appeared or went missing, neither income nor expense. */
const UNRECONCILED_KEY = "UNRECONCILED_DIFFERENCE";
const CATEGORY_HOLDER_KEYS = new Set(["EXPENSES", "INCOME"]);

/**
 * Whether what an income or expense account takes is filed under the operation's category: one of the user's own, or one of
 * the two system accounts for spending and income. The others only keep the books.
 */
export function holdsCategory(account: Pick<ReportAccount, "isSystem" | "systemKey">): boolean {
  return !account.isSystem || CATEGORY_HOLDER_KEYS.has(account.systemKey ?? "");
}

interface Range {
  entries: readonly PostedEntry[];
  accounts: readonly ReportAccount[];
  /** Local dates `YYYY-MM-DD`, both inclusive. */
  from: string;
  to: string;
}

export interface CategoryLabel {
  id: string;
  name: string;
  /** The kind of operation the category is for: a transfer and a conversion have categories too. */
  type: string;
}

export interface IncomeExpenseInput extends Range {
  /** operationId -> its category, which then takes the place of the account in the report's rows. */
  labels?: ReadonlyMap<string, CategoryLabel>;
  /** Every currency code of the ledger, in the order to list them. */
  order: readonly string[];
}

export interface CurrencyIncomeExpense {
  currency: string;
  months: { month: string; income: string; expense: string; net: string }[];
  /** `accountId` is the category's id on a row of labelled operations, so it is not always an account. */
  categories: { accountId: string; name: string; kind: AccountKind; parentId?: string; byMonth: Record<string, string>; total: string }[];
  totals: { income: string; expense: string; net: string };
  /** What balance adjustments moved, signed as its effect on the money; in no total. */
  unreconciled: { byMonth: Record<string, string>; total: string };
}

export interface IncomeExpenseReport {
  from: string;
  to: string;
  /** One block per currency with income, expense or adjustments in the range. */
  currencies: CurrencyIncomeExpense[];
}

/** Every `YYYY-MM` from the month of `from` to the month of `to`. */
function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const last = to.slice(0, 7);
  for (;;) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    months.push(key);
    if (key >= last) return months;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}

function inRange(entries: readonly PostedEntry[], r: Range): { entry: PostedEntry; month: string }[] {
  return entries.flatMap((entry) => {
    const date = dateOf(entry.effectiveAt);
    return date >= r.from && date <= r.to ? [{ entry, month: date.slice(0, 7) }] : [];
  });
}

const add = (map: Map<string, Decimal>, key: string, value: string) => map.set(key, (map.get(key) ?? d("0")).plus(value));
const sum = (values: Iterable<Decimal>) => [...values].reduce((a, b) => a.plus(b), d("0"));

interface CategoryRow {
  id: string;
  name: string;
  kind: AccountKind;
  parentId?: string;
  byMonth: Map<string, Decimal>;
}

/** The row a posting counts in: its operation's category, else its account. */
function rowOf(account: ReportAccount, label: CategoryLabel | undefined): Omit<CategoryRow, "byMonth"> {
  // A category's row holds one kind only: the tax withheld from a labelled salary is not salary.
  if (holdsCategory(account) && label?.type === account.kind) return { id: label.id, name: label.name, kind: account.kind };
  return { id: account.id, name: account.name, kind: account.kind, ...(account.parentId !== undefined && { parentId: account.parentId }) };
}

/** What one currency's postings add up to, before it is written out. */
interface CurrencyBook {
  rows: Map<string, CategoryRow>;
  unreconciled: Map<string, Decimal>;
}

const byMonthText = (byMonth: ReadonlyMap<string, Decimal>): Record<string, string> =>
  Object.fromEntries([...byMonth].sort(([x], [y]) => compareText(x, y)).map(([m, v]) => [m, v.toFixed()]));

function blockOf(currency: string, { rows, unreconciled }: CurrencyBook, months: readonly string[]): CurrencyIncomeExpense {
  const categories = [...rows.values()]
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareText(a.name, b.name) || compareText(a.id, b.id))
    .map(({ id, name, kind, parentId, byMonth }) => ({
      accountId: id,
      name,
      kind,
      ...(parentId !== undefined && { parentId }),
      byMonth: byMonthText(byMonth),
      total: sum(byMonth.values()).toFixed(),
    }));

  const monthTotal = (kind: AccountKind, month: string) =>
    sum([...rows.values()].filter((row) => row.kind === kind).map((row) => row.byMonth.get(month) ?? d("0")));
  const totalsByMonth = months.map((month) => {
    const income = monthTotal("INCOME", month);
    const expense = monthTotal("EXPENSE", month);
    return { month, income, expense, net: income.minus(expense) };
  });
  const income = sum(totalsByMonth.map((r) => r.income));
  const expense = sum(totalsByMonth.map((r) => r.expense));

  return {
    currency,
    months: totalsByMonth.map((r) => ({ month: r.month, income: r.income.toFixed(), expense: r.expense.toFixed(), net: r.net.toFixed() })),
    categories,
    totals: { income: income.toFixed(), expense: expense.toFixed(), net: income.minus(expense).toFixed() },
    unreconciled: { byMonth: byMonthText(unreconciled), total: sum(unreconciled.values()).toFixed() },
  };
}

/** Income and expense per currency, local month and category: nothing is converted or added across currencies. */
export function incomeExpense(input: IncomeExpenseInput): IncomeExpenseReport {
  const byId = new Map(input.accounts.map((a) => [a.id, a]));
  const books = new Map<string, CurrencyBook>();
  const bookOf = (currency: string): CurrencyBook => {
    const book = books.get(currency) ?? { rows: new Map(), unreconciled: new Map() };
    books.set(currency, book);
    return book;
  };

  for (const { entry, month } of inRange(input.entries, input)) {
    for (const p of entry.postings) {
      const account = byId.get(p.accountId);
      if (account === undefined) continue;
      if (account.systemKey === UNRECONCILED_KEY) {
        // A debit here is money that went missing from an account.
        add(bookOf(p.currency.code).unreconciled, month, p.amount.negated().toFixed());
        continue;
      }
      if ((account.kind !== "INCOME" && account.kind !== "EXPENSE") || !holdsCategory(account)) continue;
      const { rows } = bookOf(p.currency.code);
      const target = rowOf(account, input.labels?.get(entry.operationId));
      const row = rows.get(target.id) ?? { ...target, byMonth: new Map<string, Decimal>() };
      rows.set(row.id, row);
      // Income is a credit (negative), expense a debit: both show as positive.
      add(row.byMonth, month, (account.kind === "INCOME" ? p.amount.negated() : p.amount).toFixed());
    }
  }

  const months = monthsBetween(input.from, input.to);
  return {
    from: input.from,
    to: input.to,
    currencies: [...books]
      .sort(([a], [b]) => input.order.indexOf(a) - input.order.indexOf(b))
      .map(([currency, book]) => blockOf(currency, book, months)),
  };
}

export interface CashFlowReport {
  currency: string;
  months: { month: string; inflow: string; outflow: string; net: string }[];
  total: { inflow: string; outflow: string; net: string };
}

/**
 * Cash flow in the functional currency. Per entry, the net change of the non-system ASSET accounts is an inflow when
 * positive and an outflow when negative, so a transfer between own accounts shows nothing (decision 7). A reversal subtracts
 * from the side of the entry it reverses, so a correction leaves both gross columns as if the original never happened.
 */
export function cashFlow(input: Range & { functional: Currency }): CashFlowReport {
  const scale = input.functional.scale;
  const cash = new Set(input.accounts.filter((a) => a.kind === "ASSET" && !a.isSystem).map((a) => a.id));
  const inflow = new Map<string, Decimal>();
  const outflow = new Map<string, Decimal>();

  const cashNet = (entry: PostedEntry) => sum(entry.postings.filter((p) => cash.has(p.accountId)).map((p) => p.functionalAmount));
  const byId = new Map(input.entries.map((e) => [e.id, e]));

  for (const { entry, month } of inRange(input.entries, input)) {
    const net = cashNet(entry);
    // A reversal takes the original back out of the side it was on (a negative amount there); it is not money moving the other way.
    const original = entry.kind === "REVERSAL" && entry.reversesEntryId !== undefined ? byId.get(entry.reversesEntryId) : undefined;
    const side = original === undefined ? net : cashNet(original);
    if (side.greaterThan(0)) add(inflow, month, net.toFixed());
    else if (side.lessThan(0)) add(outflow, month, net.negated().toFixed());
  }

  const zero = d("0");
  const months = monthsBetween(input.from, input.to).map((month) => {
    const i = inflow.get(month) ?? zero;
    const o = outflow.get(month) ?? zero;
    return { month, inflow: i.toFixed(scale), outflow: o.toFixed(scale), net: i.minus(o).toFixed(scale) };
  });
  const totalIn = sum(inflow.values());
  const totalOut = sum(outflow.values());
  return {
    currency: input.functional.code,
    months,
    total: { inflow: totalIn.toFixed(scale), outflow: totalOut.toFixed(scale), net: totalIn.minus(totalOut).toFixed(scale) },
  };
}
