import type { MoneyInput, PostCommand } from "@/server/application/commands";
import { ValidationError } from "@/server/application/errors";
import {
  Money,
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

/** Routes a validated command to its domain planner. Costs, values and rates a command may state are ignored. */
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

  switch (command.type) {
    case "OPENING_BALANCE":
      return planOpeningBalance(ctx, { accountId: command.accountId, amount: money(command.amount) });
    case "INCOME":
      return planIncome(ctx, { assetAccountId: command.assetAccountId, incomeLines: command.incomeLines.map(lineOf) });
    case "EXPENSE":
      return planExpense(ctx, { assetAccountId: command.assetAccountId, lines: command.lines.map(lineOf) });
    case "TRANSFER":
      return planTransfer(ctx, {
        fromAccountId: command.fromAccountId,
        toAccountId: command.toAccountId,
        amount: money(command.amount),
      });
    case "CONVERSION":
      return planConversion(ctx, {
        fromAccountId: command.fromAccountId,
        toAccountId: command.toAccountId,
        from: money(command.from),
        to: money(command.to),
      });
    case "ADJUSTMENT":
      return planAdjustment(ctx, {
        accountId: command.accountId,
        direction: command.direction,
        amount: money(command.amount),
        reason: command.reason,
      });
    default:
      return assertNever(command);
  }
}

function assertNever(value: never): never {
  throw new ValidationError([`tipo de operación no admitido: ${JSON.stringify(value)}`]);
}
