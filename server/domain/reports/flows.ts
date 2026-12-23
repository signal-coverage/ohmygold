import { type Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { AccountKind, PostedEntry } from "@/server/domain/ledger/types";
import type { ExchangeRate } from "@/server/domain/rates/rates";
import { toLocalDate } from "@/server/domain/time/local-date";
import { valueAmount, type ValuationPolicy } from "@/server/domain/reports/valuation";
import { KIND_ORDER, compareText, type ReportAccount, type UnvaluedLine } from "@/server/domain/reports/types";

const FX_KEYS = new Set(["REALIZED_FX_GAIN", "REALIZED_FX_LOSS"]);

interface Range {
  entries: readonly PostedEntry[];
  accounts: readonly ReportAccount[];
  /** The ledger timezone: months and range edges are local (R13). */
  timezone: string;
  /** Local dates `YYYY-MM-DD`, both inclusive. */
  from: string;
  to: string;
}

export interface IncomeExpenseInput extends Range {
  display: Currency;
  functional: Currency;
  rates: readonly ExchangeRate[];
  policy: ValuationPolicy;
}

export interface IncomeExpenseReport {
  from: string;
  to: string;
  displayCurrency: string;
  basis: { rateSource: string; maxAgeMs: number; valuation: "rate at each entry date" };
  months: { month: string; income: string; expense: string; net: string }[];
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
    const date = toLocalDate(entry.effectiveAt, r.timezone);
    return date >= r.from && date <= r.to ? [{ entry, month: date.slice(0, 7) }] : [];
  });
}

const add = (map: Map<string, Decimal>, key: string, value: string) => map.set(key, (map.get(key) ?? d("0")).plus(value));
const sum = (values: Iterable<Decimal>) => [...values].reduce((a, b) => a.plus(b), d("0"));

/** Income and expense per local month and category, in the display currency, each posting valued at the rate of its own entry date. */
export function incomeExpense(input: IncomeExpenseInput): IncomeExpenseReport {
  const scale = input.display.scale;
  const byId = new Map(input.accounts.map((a) => [a.id, a]));
  const perAccount = new Map<string, Map<string, Decimal>>();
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
      if (!isFx && !perAccount.has(account.id)) perAccount.set(account.id, new Map());
      if ("unvalued" in valued) {
        unvalued.push({ accountId: account.id, currency: input.functional.code, at: entry.effectiveAt.toISOString(), reason: valued.unvalued });
        continue;
      }
      if (isFx) add(fx, month, valued.value);
      else add(perAccount.get(account.id)!, month, valued.value);
    }
  }

  const months = monthsBetween(input.from, input.to);
  const categories = input.accounts
    .filter((a) => perAccount.has(a.id))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareText(a.name, b.name) || compareText(a.id, b.id))
    .map((a) => {
      const values = perAccount.get(a.id)!;
      return {
        accountId: a.id,
        name: a.name,
        kind: a.kind,
        ...(a.parentId !== undefined && { parentId: a.parentId }),
        byMonth: Object.fromEntries([...values].sort(([x], [y]) => compareText(x, y)).map(([m, v]) => [m, v.toFixed(scale)])),
        total: sum(values.values()).toFixed(scale),
      };
    });

  const monthTotal = (kind: AccountKind, month: string) =>
    sum(input.accounts.filter((a) => a.kind === kind).map((a) => perAccount.get(a.id)?.get(month) ?? d("0")));
  const rows = months.map((month) => {
    const income = monthTotal("INCOME", month);
    const expense = monthTotal("EXPENSE", month);
    return { month, income, expense, net: income.minus(expense) };
  });
  const income = sum(rows.map((r) => r.income));
  const expense = sum(rows.map((r) => r.expense));

  return {
    from: input.from,
    to: input.to,
    displayCurrency: input.display.code,
    basis: { rateSource: input.policy.source, maxAgeMs: input.policy.maxAgeMs, valuation: "rate at each entry date" },
    months: rows.map((r) => ({ month: r.month, income: r.income.toFixed(scale), expense: r.expense.toFixed(scale), net: r.net.toFixed(scale) })),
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
