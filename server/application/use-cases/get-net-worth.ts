import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { currencyCode, entriesAsOf, instant, readReport, reportBase } from "@/server/application/use-cases/reports-shared";
import { nativeBalances, netWorth, type NetWorthReport } from "@/server/domain";

const schema = z.object({ ...reportBase, asOf: instant.optional(), displayCurrency: currencyCode.optional() });

export interface GetNetWorthInput {
  ledgerId: string;
  actor: Actor;
  asOf?: Date;
  /** Defaults to the member's saved setting, else the functional currency. */
  displayCurrency?: string;
  /** Reproduces the report as the ledger knew it then. Without `asOf`, the report is also dated then (R18). */
  recordedUpTo?: Date;
}

/** Net worth at the closing rate, with the basis shown and every unvalued line listed (R5). */
export async function getNetWorth(deps: UseCaseDeps, input: GetNetWorthInput): Promise<NetWorthReport> {
  const parsed = parseInput(schema, input);
  return readReport(deps, parsed, (ctx) => {
    const asOf = parsed.asOf ?? (parsed.recordedUpTo ? ctx.toWall(parsed.recordedUpTo) : ctx.now);
    const entries = entriesAsOf(ctx.entries, asOf);
    return netWorth({ accounts: ctx.accounts, balances: nativeBalances(entries, ctx.accounts), display: ctx.display, rates: ctx.rates, asOf, policy: ctx.policy });
  });
}
