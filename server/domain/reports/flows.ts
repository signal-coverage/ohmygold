import { type Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { AccountKind, PostedEntry } from "@/server/domain/ledger/types";
import type { ExchangeRate } from "@/server/domain/rates/rates";
import { dateOf } from "@/server/domain/time/local-date";
import { valueAmount, type ValuationPolicy } from "@/server/domain/reports/valuation";
import { KIND_ORDER, compareText, type ReportAccount, type UnvaluedLine } from "@/server/domain/reports/types";

const FX_KEYS = new Set(["REALIZED_FX_GAIN", "REALIZED_FX_LOSS"]);
/** The system accounts that hold labelled spending and income; what it was for is the operation's category. */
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
  display: Currency;
  functional: Currency;
  rates: readonly ExchangeRate[];
  policy: ValuationPolicy;
  /** operationId -> its category, which then takes the place of the account in the report's rows. */
  labels?: ReadonlyMap<string, CategoryLabel>;
}

export interface IncomeExpenseReport {
  from: string;
  to: string;
  displayCurrency: string;
  basis: { rateSource: string; maxAgeMs: number; valuation: "rate at each entry date" };
  months: { month: string; income: string; expense: string; net: string }[];
  /** `accountId` is the category's id on a row of labelled operations, so it is not always an account. */
  categories: { accountId: string; name: string; kind: AccountKind; parentId?: string; byMonth: Record<string, string>; total: string }[];
  /** Realized FX gain positive, loss negative; never part of income or expense. */
  realizedFx: { byMonth: Record<string, string>; total: string };
  totals: { income: string; expense: string; net: string };
  complete: boolean;
  unvalued: UnvaluedLine[];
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

/** Income and expense per local month and category, in the display currency, each posting valued at the rate of its own entry date. */
export function incomeExpense(input: IncomeExpenseInput): IncomeExpenseReport {
  const scale = input.display.scale;
  const byId = new Map(input.accounts.map((a) => [a.id, a]));
  const rows = new Map<string, CategoryRow>();
  const fx = new Map<string, Decimal>();
  const unvalued: UnvaluedLine[] = [];

  for (const { entry, month } of inRange(input.entries, input)) {
    for (const p of entry.postings) {
      const account = byId.get(p.accountId);
      if (account === undefined || (account.kind !== "INCOME" && account.kind !== "EXPENSE")) continue;
      const isFx = account.systemKey !== undefined && FX_KEYS.has(account.systemKey);
      // Income and gains are credits (negative); expenses and losses are debits. Realized FX is gain-positive, so both flip.
      const amount = account.kind === "INCOME" || isFx ? p.functionalAmount.negated() : p.functionalAmount;
      const valued = valueAmount(input.rates, amount, input.functional.code, input.display.code, entry.effectiveAt, input.policy, scale);
      const target = isFx ? undefined : rowOf(account, input.labels?.get(entry.operationId));
      if (target !== undefined && !rows.has(target.id)) rows.set(target.id, { ...target, byMonth: new Map() });
      if ("unvalued" in valued) {
        // The row's id, so that the reader can tell which line misses this amount.
        unvalued.push({ accountId: target?.id ?? account.id, currency: input.functional.code, at: entry.effectiveAt.toISOString(), reason: valued.unvalued });
        continue;
      }
      add(target === undefined ? fx : rows.get(target.id)!.byMonth, month, valued.value);
    }
  }

  const categories = [...rows.values()]
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareText(a.name, b.name) || compareText(a.id, b.id))
    .map(({ id, name, kind, parentId, byMonth }) => ({
      accountId: id,
      name,
      kind,
      ...(parentId !== undefined && { parentId }),
      byMonth: Object.fromEntries([...byMonth].sort(([x], [y]) => compareText(x, y)).map(([m, v]) => [m, v.toFixed(scale)])),
      total: sum(byMonth.values()).toFixed(scale),
    }));

  const monthTotal = (kind: AccountKind, month: string) =>
    sum([...rows.values()].filter((row) => row.kind === kind).map((row) => row.byMonth.get(month) ?? d("0")));
  const totalsByMonth = monthsBetween(input.from, input.to).map((month) => {
    const income = monthTotal("INCOME", month);
    const expense = monthTotal("EXPENSE", month);
    return { month, income, expense, net: income.minus(expense) };
  });
  const income = sum(totalsByMonth.map((r) => r.income));
  const expense = sum(totalsByMonth.map((r) => r.expense));

  return {
    from: input.from,
    to: input.to,
    displayCurrency: input.display.code,
    basis: { rateSource: input.policy.source, maxAgeMs: input.policy.maxAgeMs, valuation: "rate at each entry date" },
    months: totalsByMonth.map((r) => ({ month: r.month, income: r.income.toFixed(scale), expense: r.expense.toFixed(scale), net: r.net.toFixed(scale) })),
    categories,
    realizedFx: {
      byMonth: Object.fromEntries([...fx].sort(([x], [y]) => compareText(x, y)).map(([m, v]) => [m, v.toFixed(scale)])),
      total: sum(fx.values()).toFixed(scale),
    },
    totals: { income: income.toFixed(scale), expense: expense.toFixed(scale), net: income.minus(expense).toFixed(scale) },
    complete: unvalued.length === 0,
    unvalued,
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
