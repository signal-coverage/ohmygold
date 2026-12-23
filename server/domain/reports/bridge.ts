import { type Decimal, d } from "@/server/domain/money/decimal";
import type { Currency } from "@/server/domain/money/money";
import type { PostedEntry } from "@/server/domain/ledger/types";
import type { ExchangeRate } from "@/server/domain/rates/rates";
import { endOfLocalDate, toLocalDate } from "@/server/domain/time/local-date";
import { bookIdentity } from "@/server/domain/reports/book-identity";
import { nativeBalances } from "@/server/domain/reports/balances";
import { incomeExpense } from "@/server/domain/reports/flows";
import { netWorth } from "@/server/domain/reports/net-worth";
import type { ReportAccount, UnvaluedLine } from "@/server/domain/reports/types";
import { valueAmount, type ValuationPolicy } from "@/server/domain/reports/valuation";

export interface NetWorthBridgeInput {
  entries: readonly PostedEntry[];
  accounts: readonly ReportAccount[];
  timezone: string;
  /** Local dates `YYYY-MM-DD`, inclusive. */
  from: string;
  to: string;
  functional: Currency;
  display: Currency;
  rates: readonly ExchangeRate[];
  policy: ValuationPolicy;
  /** The report is never dated after this: a period still running closes at `now`, not at its last day (R17). */
  now: Date;
}

export interface NetWorthBridge {
  from: string;
  to: string;
  currency: string;
  /** The instant the closing figure is taken at: the end of `to`, or `now` when the period has not ended. */
  closingAt: string;
  /** Market net worth at the end of the day before `from` and at the end of `to` (or `closingAt`). */
  opening: string;
  closing: string;
  lines: {
    income: string;
    expenses: string;
    /** Gain positive, loss negative. */
    realizedFx: string;
    equityAndOpening: string;
    /** Change in (market - book): the value change of foreign holdings that has not been realized. Null when a holding could not be valued: inventing a figure would pass the missing value off as a loss. */
    unrealizedFxChange: string | null;
    /** Only in a display currency other than the functional one: the labelled residual of translating at different dates (R19). */
    translationDifference?: string | null;
  };
  /** The exact functional-currency identity holds: `closing - opening = income - expenses + realizedFx + equityAndOpening + unrealizedFxChange`. False when it cannot be shown because a holding was not valued. */
  reconciles: boolean;
  /** False when a balance or flow could not be valued; the figures then leave that part out. */
  complete: boolean;
  unvalued: UnvaluedLine[];
}

function previousDate(date: string): string {
  const [y, m, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, day - 1)).toISOString().slice(0, 10);
}

/** What moved net worth between two dates: income, spending, realized FX, equity and opening balances, and unrealized FX. */
export function netWorthBridge(input: NetWorthBridgeInput): NetWorthBridge {
  const { accounts, functional, display, rates, policy } = input;
  const capped = (at: Date) => (at.getTime() > input.now.getTime() ? input.now : at);
  const openAt = capped(endOfLocalDate(previousDate(input.from), input.timezone));
  const closeAt = capped(endOfLocalDate(input.to, input.timezone));
  const upTo = (at: Date) => input.entries.filter((e) => e.effectiveAt.getTime() <= at.getTime());
  const market = (at: Date, currency: Currency) =>
    netWorth({ accounts, balances: nativeBalances(upTo(at), accounts), display: currency, rates, asOf: at, policy });
  const inRange = input.entries.filter((e) => {
    const date = toLocalDate(e.effectiveAt, input.timezone);
    return date >= input.from && date <= input.to && e.effectiveAt.getTime() <= closeAt.getTime();
  });

  const openF = market(openAt, functional);
  const closeF = market(closeAt, functional);
  const flows = bookIdentity(inRange, accounts);
  const unrealizedAt = (nw: { total: string }, at: Date) => d(nw.total).minus(bookIdentity(upTo(at), accounts).book);
  // Market minus book only means something when every holding was valued; otherwise the unvalued part would show as a loss.
  const marketComplete = openF.unvalued.length === 0 && closeF.unvalued.length === 0;
  const unrealizedF = marketComplete ? unrealizedAt(closeF, closeAt).minus(unrealizedAt(openF, openAt)) : null;
  const reconciles =
    unrealizedF !== null && d(closeF.total).minus(d(openF.total)).equals(flows.income.minus(flows.expenses).plus(flows.realizedFx).plus(flows.equityAndOpening).plus(unrealizedF));

  const unvalued: UnvaluedLine[] = [...openF.unvalued, ...closeF.unvalued];
  const scale = display.scale;
  const fixed = (v: Decimal) => v.toFixed(scale);

  if (display.code === functional.code) {
    return {
      from: input.from,
      to: input.to,
      currency: display.code,
      closingAt: closeAt.toISOString(),
      opening: openF.total,
      closing: closeF.total,
      lines: {
        income: fixed(flows.income),
        expenses: fixed(flows.expenses),
        realizedFx: fixed(flows.realizedFx),
        equityAndOpening: fixed(flows.equityAndOpening),
        unrealizedFxChange: unrealizedF === null ? null : fixed(unrealizedF),
      },
      reconciles,
      complete: unvalued.length === 0,
      unvalued: dedupe(unvalued),
    };
  }

  // Display currency: flows at their own entry dates, unrealized change at the closing rate, the rest is translation.
  const openD = market(openAt, display);
  const closeD = market(closeAt, display);
  const flowsD = incomeExpense({ entries: inRange, accounts, timezone: input.timezone, from: input.from, to: input.to, display, functional, rates, policy });
  let equityD = d("0");
  let gap = unrealizedF === null;
  const equityIds = new Set(accounts.filter((a) => a.kind === "EQUITY" || ((a.kind === "ASSET" || a.kind === "LIABILITY") && a.isSystem)).map((a) => a.id));
  for (const entry of inRange) {
    for (const p of entry.postings) {
      if (!equityIds.has(p.accountId)) continue;
      const valued = valueAmount(rates, p.functionalAmount.negated(), functional.code, display.code, entry.effectiveAt, policy, scale);
      if ("unvalued" in valued) gap = true;
      if ("unvalued" in valued) unvalued.push({ accountId: p.accountId, currency: functional.code, at: entry.effectiveAt.toISOString(), reason: valued.unvalued });
      else equityD = equityD.plus(valued.value);
    }
  }
  const unrealizedValued = unrealizedF === null ? null : valueAmount(rates, unrealizedF, functional.code, display.code, closeAt, policy, scale);
  if (unrealizedValued !== null && "unvalued" in unrealizedValued) {
    gap = true;
    unvalued.push({ currency: functional.code, at: closeAt.toISOString(), reason: unrealizedValued.unvalued });
  }
  const unrealizedD = unrealizedValued === null || "unvalued" in unrealizedValued ? null : d(unrealizedValued.value);

  const incomeD = d(flowsD.totals.income);
  const expensesD = d(flowsD.totals.expense);
  const fxD = d(flowsD.realizedFx.total);
  // The residual is only a translation difference when nothing is missing from it; a gap would pose as one.
  gap = gap || openD.unvalued.length > 0 || closeD.unvalued.length > 0 || flowsD.unvalued.length > 0;
  const translation = gap || unrealizedD === null ? null : d(closeD.total).minus(openD.total).minus(incomeD.minus(expensesD).plus(fxD).plus(equityD).plus(unrealizedD));
  unvalued.push(...openD.unvalued, ...closeD.unvalued, ...flowsD.unvalued);

  return {
    from: input.from,
    to: input.to,
    currency: display.code,
    closingAt: closeAt.toISOString(),
    opening: openD.total,
    closing: closeD.total,
    lines: {
      income: fixed(incomeD),
      expenses: fixed(expensesD),
      realizedFx: fixed(fxD),
      equityAndOpening: fixed(equityD),
      unrealizedFxChange: unrealizedD === null ? null : fixed(unrealizedD),
      translationDifference: translation === null ? null : fixed(translation),
    },
    reconciles,
    complete: unvalued.length === 0 && openF.complete && closeF.complete,
    unvalued: dedupe(unvalued),
  };
}

function dedupe(lines: UnvaluedLine[]): UnvaluedLine[] {
  const seen = new Set<string>();
  return lines.filter((l) => {
    const key = `${l.accountId ?? ""}|${l.currency}|${l.at}|${l.reason}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
