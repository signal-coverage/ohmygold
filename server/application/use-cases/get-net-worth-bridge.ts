import { z } from "zod";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import type { PeriodReportInput } from "@/server/application/use-cases/get-income-expense";
import { currencyCode, dateRange, readReport, reportBase, requireOrderedRange } from "@/server/application/use-cases/reports-shared";
import { netWorthBridge, type NetWorthBridge } from "@/server/domain";

const schema = z.object({ ...reportBase, ...dateRange, displayCurrency: currencyCode.optional() });

/** What moved net worth over a period: income, spending, realized FX, equity and opening balances, unrealized FX. */
export async function getNetWorthBridge(deps: UseCaseDeps, input: PeriodReportInput): Promise<NetWorthBridge> {
  const parsed = parseInput(schema, input);
  requireOrderedRange(parsed);
  return readReport(deps, parsed, (ctx) =>
    netWorthBridge({
      entries: ctx.entries,
      accounts: ctx.accounts,
      timezone: ctx.ledger.timezone,
      from: parsed.from,
      to: parsed.to,
      functional: ctx.functional,
      display: ctx.display,
      rates: ctx.rates,
      policy: ctx.policy,
      now: parsed.recordedUpTo ?? ctx.now,
    }),
  );
}
