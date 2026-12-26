import { z } from "zod";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import type { PeriodReportInput } from "@/server/application/use-cases/get-income-expense";
import { dateRange, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { cashFlow, type CashFlowReport } from "@/server/domain";

const schema = z.object({ ...reportBase, ...dateRange });

/** What the money accounts held, took in, spent, converted and had adjusted, by month and per currency. */
export async function getCashFlow(deps: UseCaseDeps, input: PeriodReportInput): Promise<CashFlowReport> {
  const parsed = parseInput(schema, input);
  requireOrderedRange(parsed);
  return readReport(deps, parsed, (ctx) =>
    cashFlow({
      entries: ctx.entries,
      operations: ctx.operations,
      accounts: ctx.accounts,
      from: parsed.from,
      to: parsed.to,
      order: ctx.currencyOrder,
    }),
  );
}
