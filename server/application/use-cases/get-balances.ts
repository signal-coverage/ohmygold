import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { entriesAsOf, instant, readReport, reportBase } from "@/server/application/use-cases/reports-shared";
import { nativeBalances, type BalanceLine } from "@/server/domain";

const schema = z.object({ ...reportBase, asOf: instant.optional() });

export interface GetBalancesInput {
  ledgerId: string;
  actor: Actor;
  /** Defaults to `recordedUpTo` when given (so the report reproduces), else now. Entries dated later are future and stay out (R17). */
  asOf?: Date;
  recordedUpTo?: Date;
}

/** Native and functional balance of every account that has postings, as of an instant. */
export async function getBalances(deps: UseCaseDeps, input: GetBalancesInput): Promise<{ asOf: string; lines: BalanceLine[] }> {
  const parsed = parseInput(schema, input);
  return readReport(deps, parsed, (ctx) => {
    const asOf = parsed.asOf ?? (parsed.recordedUpTo ? ctx.toWall(parsed.recordedUpTo) : ctx.now);
    return { asOf: asOf.toISOString(), lines: nativeBalances(entriesAsOf(ctx.entries, asOf), ctx.accounts) };
  });
}
