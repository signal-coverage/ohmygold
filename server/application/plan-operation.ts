import type { MoneyInput, PostCommand } from "@/server/application/commands";
import { ValidationError } from "@/server/application/errors";
import {
  Money,
  overrideRate,
  planAdjustment,
  planConversion,
  planExpense,
  planIncome,
  planOpeningBalance,
  planTransfer,
  type Currency,
  type PlannedEntry,
  type PostingContext,
} from "@/server/domain";

/** Routes a validated command to its domain planner. Rate overrides win over the rate table. */
export function planOperation(
  ctx: PostingContext,
  command: PostCommand,
  currencies: ReadonlyMap<string, Currency>,
): PlannedEntry {
  const money = (input: MoneyInput): Money => {
    const currency = currencies.get(input.currency);
    if (currency === undefined) throw new ValidationError([`moneda desconocida: ${input.currency}`]);
    return Money.of(input.amount, currency);
  };
  const lineOf = (line: { accountId: string; amount: MoneyInput }) => ({ accountId: line.accountId, amount: money(line.amount) });
  const feeOf = (fee: { amount: MoneyInput; expenseAccountId: string }) => ({ amount: money(fee.amount), expenseAccountId: fee.expenseAccountId });
  const withOverrides = applyOverrides(ctx, command);

  switch (command.type) {
    case "OPENING_BALANCE":
      return planOpeningBalance(withOverrides, {
        accountId: command.accountId,
        amount: money(command.amount),
        ...(command.cost && {
          cost: command.cost.kind === "EXPLICIT" ? { kind: "EXPLICIT" as const, functional: money(command.cost.functional) } : { kind: "ASSUMED_AT_MARKET" as const },
        }),
      });
    case "INCOME":
      return planIncome(withOverrides, {
        assetAccountId: command.assetAccountId,
        incomeLines: command.incomeLines.map(lineOf),
        ...(command.deductionLines && { deductionLines: command.deductionLines.map(lineOf) }),
      });
    case "EXPENSE":
      return planExpense(withOverrides, { assetAccountId: command.assetAccountId, lines: command.lines.map(lineOf) });
    case "TRANSFER":
      return planTransfer(withOverrides, {
        fromAccountId: command.fromAccountId,
        toAccountId: command.toAccountId,
        amount: money(command.amount),
        ...(command.fee && { fee: feeOf(command.fee) }),
      });
    case "CONVERSION":
      return planConversion(withOverrides, {
        fromAccountId: command.fromAccountId,
        toAccountId: command.toAccountId,
        from: money(command.from),
        to: money(command.to),
        ...(command.executedFunctional && { executedFunctional: money(command.executedFunctional) }),
        ...(command.fee && { fee: feeOf(command.fee) }),
      });
    case "ADJUSTMENT":
      return planAdjustment(withOverrides, {
        accountId: command.accountId,
        direction: command.direction,
        amount: money(command.amount),
        reason: command.reason,
      });
    default:
      return assertNever(command);
  }
}

function applyOverrides(ctx: PostingContext, command: PostCommand): PostingContext {
  const overrides = command.rateOverrides;
  if (!overrides || overrides.length === 0) return ctx;
  const byPair = new Map(overrides.map((o) => [`${o.base}/${o.quote}`, o]));
  return {
    ...ctx,
    resolveRate: (query) => {
      const override = byPair.get(`${query.base}/${query.quote}`);
      if (override === undefined) return ctx.resolveRate(query);
      return overrideRate({ rate: override.rate, at: ctx.effectiveAt, source: "USER_OVERRIDE", reason: override.reason });
    },
  };
}

function assertNever(value: never): never {
  throw new ValidationError([`tipo de operación no admitido: ${JSON.stringify(value)}`]);
}
