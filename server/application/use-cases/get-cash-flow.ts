import { z } from "zod";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import type { PeriodReportInput } from "@/server/application/use-cases/get-income-expense";
import { dateRange, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { cashFlow, type CashFlowReport } from "@/server/domain";

const schema = z.object({ ...reportBase, ...dateRange });

/** Monthly inflow, outflow and net of the non-system asset accounts, in the functional currency (never the display one). */
export async function getCashFlow(deps: UseCaseDeps, input: Omit<PeriodReportInput, "displayCurrency">): Promise<CashFlowReport> {
  const parsed = parseInput(schema, input);
  requireOrderedRange(parsed);
  return readReport(deps, parsed, (ctx) =>
    cashFlow({ entries: ctx.entries, accounts: ctx.accounts, timezone: ctx.ledger.timezone, from: parsed.from, to: parsed.to, functional: ctx.functional }),
  );
}
