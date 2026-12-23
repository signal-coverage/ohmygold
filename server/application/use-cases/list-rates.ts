import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({ ledgerId: z.string().min(1), actor: z.object({ userId: z.string().min(1) }) });

export interface RateDto {
  id: string;
  base: string;
  quote: string;
  /** Units of `quote` per 1 unit of `base`. */
  rate: string;
  effectiveAt: string;
  source: string;
  sourceType: "MANUAL" | "IMPORTED" | "API";
  supersedesId?: string;
  createdAt: string;
}

/** Every rate of the ledger, superseded ones included (a correction keeps its original), ordered by effective date. */
export async function listRates(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<RateDto[]> {
  const { ledgerId, actor } = parseInput(schema, input);
  const rates = await deps.uow.run({ ledgerId, actor, mode: "read" }, (tx) => tx.rates.all());
  return rates.map((r) => ({
    id: r.id,
    base: r.base,
    quote: r.quote,
    rate: r.rate.toFixed(),
    effectiveAt: r.effectiveAt.toISOString(),
    source: r.source,
    sourceType: r.sourceType,
    ...(r.supersedesId !== undefined && { supersedesId: r.supersedesId }),
    createdAt: r.createdAt.toISOString(),
  }));
}
