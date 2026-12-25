import { z } from "zod";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { categoryOf, entriesAsOf, readReport, reportBase, type ReportContext } from "@/server/application/use-cases/reports-shared";
import { isCategory, isMoney } from "@/server/application/wallet/accounts";
import { movementsByCurrency, orderByUse } from "@/server/application/wallet/currency-order";
import { liveEntries } from "@/server/application/wallet/live-entries";
import { compareText, computeBalances, d, dateOf, roundHalfEven, type AccountKind, type Decimal } from "@/server/domain";

const schema = z.object({ ledgerId: reportBase.ledgerId, actor: reportBase.actor });

/** How many months, the current one included, the spending and income trend covers. */
const TREND_MONTHS = 6;

export interface Figure {
  currency: string;
  amount: string;
}

export interface WalletAccount {
  accountId: string;
  name: string;
  subtype: string;
  currency: string;
  balance: string;
  hasMovements: boolean;
}

export interface MonthFlow {
  /** `YYYY-MM`. */
  month: string;
  spent: string;
  earned: string;
}

export interface CurrencyFlow {
  currency: string;
  spent: string;
  earned: string;
  trend: MonthFlow[];
}

export interface CategorySpending {
  /** The category's id, or the account's for what has none: only what was recorded before the category was required. */
  categoryId: string;
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
  /** Below zero when the month annulled more than it recorded. */
  amount: string;
  /** Its share of the categories above zero; absent for one below zero. */
  percent?: number;
}

export interface CurrencySpending {
  currency: string;
  total: string;
  categories: CategorySpending[];
}

export interface WalletOverview {
  /** The first currency in the order of `orderByUse`; the functional one when there is nothing to order. */
  currency: string;
  /** `YYYY-MM` of the caller's wall clock. */
  month: string;
  /** A figure per currency with a money account. This and the two lists below are in the order of `orderByUse`. */
  available: Figure[];
  accounts: WalletAccount[];
  /** The currencies of `available`, and any other with spending or income in the trend's months. */
  flows: CurrencyFlow[];
  /** This month's, for the currencies of `flows`, largest category first. */
  spending: CurrencySpending[];
}

/** What spending is gathered under. */
type Group = Pick<CategorySpending, "categoryId" | "name" | "icon" | "colour">;

/** How what is filed under no category looks. */
const UNCATEGORIZED_LOOK = { icon: "other", colour: "neutral" } as const;

/** One posting to a category: what it adds to the spending or to the income of its month. */
interface CategoryPosting {
  month: string;
  currency: string;
  kind: AccountKind;
  group: Group;
  amount: Decimal;
}

/**
 * The home's figures, never converted between currencies. Balances, spending and income count every entry dated up to now,
 * so an annulment counts on its own date, as in the period reports; `hasMovements` counts only live operations.
 */
export async function getWalletOverview(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<WalletOverview> {
  return readReport(deps, parseInput(schema, input), overviewOf);
}

function overviewOf(ctx: ReportContext): WalletOverview {
  const month = dateOf(ctx.now).slice(0, 7);
  const accounts = walletAccounts(ctx, liveEntries(ctx.entries));
  const nets = netByCategory(categoryPostings(ctx, entriesAsOf(ctx.entries, ctx.now)));
  const months = monthsUpTo(ctx.now);
  const inTrend = nets.filter((p) => months.includes(p.month));
  const held = new Set(accounts.map((a) => a.currency));
  const shown = new Set([...held, ...inTrend.map((p) => p.currency)]);
  const order = orderByUse(
    ctx.currencies.filter((c) => shown.has(c.code)),
    movementsByCurrency(ctx.entries),
  ).map((c) => c.code);

  return {
    currency: order[0] ?? ctx.functional.code,
    month,
    available: order
      .filter((currency) => held.has(currency))
      .map((currency) => ({
        currency,
        amount: total(accounts.filter((a) => a.currency === currency).map((a) => d(a.balance))).toFixed(),
      })),
    accounts,
    flows: order.map((currency) => flowOf(currency, months, inTrend)),
    spending: spendingOf(
      order,
      inTrend.filter((p) => p.month === month && p.kind === "EXPENSE"),
    ),
  };
}

/** The money accounts still in use: open, or closed but with something left in them. */
function walletAccounts(ctx: ReportContext, live: ReportContext["entries"]): WalletAccount[] {
  const balances = computeBalances(entriesAsOf(ctx.entries, ctx.now));
  const moved = new Set(live.flatMap((e) => e.postings.map((p) => p.accountId)));
  return ctx.accounts.filter(isMoney).flatMap((account) => {
    const balance = balances.get(account.id)?.native ?? d("0");
    if (account.status === "CLOSED" && balance.isZero()) return [];
    const { id: accountId, name, subtype } = account;
    return [{ accountId, name, subtype, currency: account.currency!, balance: balance.toFixed(), hasMovements: moved.has(accountId) }];
  });
}

/** What was posted to the categories, both sides counted as positive: expenses as posted, income negated. */
function categoryPostings(ctx: ReportContext, entries: ReportContext["entries"]): CategoryPosting[] {
  const accounts = new Map(ctx.accounts.filter(isCategory).map((a) => [a.id, a]));
  return entries.flatMap((entry) => {
    const label = categoryOf(ctx, entry.operationId);
    return entry.postings.flatMap((posting) => {
      const account = accounts.get(posting.accountId);
      if (!account) return [];
      // As in the income and expense report: a category holds one kind only, and what has none of its own kind counts
      // under its account.
      const group: Group =
        label?.type === account.kind
          ? { categoryId: label.id, name: label.name, icon: label.icon, colour: label.colour }
          : { categoryId: account.id, name: account.name, ...UNCATEGORIZED_LOOK };
      const amount = account.kind === "EXPENSE" ? posting.amount : posting.amount.negated();
      return [{ month: dateOf(entry.effectiveAt).slice(0, 7), currency: posting.currency.code, kind: account.kind, group, amount }];
    });
  });
}

/** One amount per month, currency, kind and category, leaving out those that add up to nothing. */
function netByCategory(postings: readonly CategoryPosting[]): CategoryPosting[] {
  const nets = new Map<string, CategoryPosting>();
  for (const posting of postings) {
    const key = [posting.month, posting.currency, posting.kind, posting.group.categoryId].join(" ");
    const net = nets.get(key);
    nets.set(key, net ? { ...net, amount: net.amount.plus(posting.amount) } : posting);
  }
  return [...nets.values()].filter((net) => !net.amount.isZero());
}

/** The `YYYY-MM` of the trend's months, oldest first, ending in the month of `now`. */
function monthsUpTo(now: Date): string[] {
  return Array.from({ length: TREND_MONTHS }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (TREND_MONTHS - 1 - i), 1)).toISOString().slice(0, 7),
  );
}

const total = (amounts: readonly Decimal[]): Decimal => amounts.reduce((sum, amount) => sum.plus(amount), d("0"));

function flowOf(currency: string, months: readonly string[], postings: readonly CategoryPosting[]): CurrencyFlow {
  const trend = months.map((month) => {
    const of = (kind: "EXPENSE" | "INCOME") =>
      total(postings.filter((p) => p.currency === currency && p.month === month && p.kind === kind).map((p) => p.amount)).toFixed();
    return { month, spent: of("EXPENSE"), earned: of("INCOME") };
  });
  const { spent, earned } = trend.at(-1)!;
  return { currency, spent, earned, trend };
}

/** `nets` are one month's expenses: one per category and currency. */
function spendingOf(currencies: readonly string[], nets: readonly CategoryPosting[]): CurrencySpending[] {
  return currencies.map((currency) => {
    const mine = nets.filter((p) => p.currency === currency);
    // What the shares add up to, as the chart draws them: a category below zero takes no part.
    const shared = total(mine.map((p) => p.amount).filter((amount) => amount.isPositive()));
    const categories = mine
      .sort((a, b) => b.amount.comparedTo(a.amount) || compareText(a.group.name, b.group.name))
      .map(({ group, amount }) => ({
        ...group,
        amount: amount.toFixed(),
        ...(amount.isPositive() && { percent: roundHalfEven(amount.times(d("100")).dividedBy(shared), 0).toNumber() }),
      }));
    return { currency, total: total(mine.map((p) => p.amount)).toFixed(), categories };
  });
}
