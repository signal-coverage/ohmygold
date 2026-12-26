import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { instant, readReport, reportBase } from "@/server/application/use-cases/reports-shared";
import { netWorth, type NetWorthReport } from "@/server/domain";

const schema = z.object({ ...reportBase, asOf: instant.optional() });

export interface GetNetWorthInput {
  ledgerId: string;
  actor: Actor;
  asOf?: Date;
  /** Reproduces the report as the ledger knew it then. Without `asOf`, the report is also dated then (R18). */
  recordedUpTo?: Date;
}

/** What is owned less what is owed, per currency. */
export async function getNetWorth(deps: UseCaseDeps, input: GetNetWorthInput): Promise<NetWorthReport> {
  const parsed = parseInput(schema, input);
  return readReport(deps, parsed, (ctx) => {
    const asOf = parsed.asOf ?? (parsed.recordedUpTo ? ctx.toWall(parsed.recordedUpTo) : ctx.now);
    return netWorth({ accounts: ctx.accounts, entries: ctx.entries, asOf, order: ctx.currencyOrder });
  });
}
