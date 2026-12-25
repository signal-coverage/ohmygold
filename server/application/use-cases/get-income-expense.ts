import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { categoryOf, currencyCode, dateRange, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { incomeExpense, type IncomeExpenseReport } from "@/server/domain";

const schema = z.object({ ...reportBase, ...dateRange, displayCurrency: currencyCode.optional() });

export interface PeriodReportInput {
  ledgerId: string;
  actor: Actor;
  /** Local dates `YYYY-MM-DD` inclusive; `from <= to`. */
  from: string;
  to: string;
  displayCurrency?: string;
  recordedUpTo?: Date;
}

/** Income and expense by month and category in the display currency, realized FX on its own line. */
export async function getIncomeExpense(deps: UseCaseDeps, input: PeriodReportInput): Promise<IncomeExpenseReport> {
  const parsed = parseInput(schema, input);
  requireOrderedRange(parsed);
  return readReport(deps, parsed, (ctx) => {
    const labels = new Map(
      [...ctx.labels.keys()].flatMap((operationId) => {
        const category = categoryOf(ctx, operationId);
        return category === undefined ? [] : [[operationId, category] as const];
      }),
    );
    return incomeExpense({
      entries: ctx.entries,
      accounts: ctx.accounts,
      labels,
      from: parsed.from,
      to: parsed.to,
      display: ctx.display,
      functional: ctx.functional,
      rates: ctx.rates,
      policy: ctx.policy,
    });
  });
}
