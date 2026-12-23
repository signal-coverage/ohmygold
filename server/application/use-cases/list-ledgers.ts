import { z } from "zod";
import type { Actor, LedgerSummary } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({ actor: z.object({ userId: z.string().min(1) }) });

/** The ledgers the actor belongs to, archived ones included. Needs no ledger scope: it is how a user finds one. */
export async function listLedgers(deps: UseCaseDeps, input: { actor: Actor }): Promise<LedgerSummary[]> {
  const { actor } = parseInput(schema, input);
  return deps.uow.listLedgers(actor);
}
