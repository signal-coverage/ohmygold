import { z } from "zod";
import { positiveDecimal } from "@/server/application/commands";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";
import { d } from "@/server/domain";

const schema = z
  .object({
    base: z.string().trim().min(1).max(16),
    quote: z.string().trim().min(1).max(16),
    rate: positiveDecimal,
    effectiveAt: z.date(),
    source: z.string().trim().min(1, "must not be blank").max(60),
    sourceType: z.enum(["MANUAL", "IMPORTED", "API"]),
    supersedesId: z.string().min(1).optional(),
  })
  .refine((r) => r.base !== r.quote, { message: "base and quote must differ", path: ["quote"] });

export interface AddExchangeRateInput {
  ledgerId: string;
  actor: Actor;
  base: string;
  quote: string;
  /** Plain decimal text: units of `quote` per unit of `base`. */
  rate: string;
  effectiveAt: Date;
  source: string;
  sourceType: "MANUAL" | "IMPORTED" | "API";
  /** The rate this one corrects. Rates are append-only: a wrong rate is superseded, never edited. */
  supersedesId?: string;
}

const FAR_FUTURE = new Date("9999-12-31T23:59:59.999Z");

export async function addExchangeRate(deps: UseCaseDeps, input: AddExchangeRateInput): Promise<{ rateId: string }> {
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);

    const known = new Set((await tx.currencies.all()).map((c) => c.code));
    const unknown = [params.base, params.quote].filter((code) => !known.has(code));
    if (unknown.length > 0) throw new ValidationError(unknown.map((code) => `currency: "${code}" is not a known currency`));

    const pair = await tx.rates.candidates(params.base, params.quote, FAR_FUTURE);
    const superseded = new Set(pair.flatMap((r) => (r.supersedesId ? [r.supersedesId] : [])));
    const samePair = (r: { base: string; quote: string; source: string }) => r.base === params.base && r.quote === params.quote && r.source === params.source;

    if (params.supersedesId !== undefined) {
      const target = pair.find((r) => r.id === params.supersedesId && samePair(r));
      if (!target) throw new ValidationError([`supersedesId: no ${params.base}/${params.quote} rate from "${params.source}" with that id`]);
      if (superseded.has(target.id)) throw new ValidationError(["supersedesId: that rate was already superseded"]);
    } else {
      const clash = pair.find((r) => samePair(r) && !superseded.has(r.id) && r.effectiveAt.getTime() === params.effectiveAt.getTime());
      if (clash) {
        throw new ValidationError([`a ${params.base}/${params.quote} rate from "${params.source}" at ${params.effectiveAt.toISOString()} already exists; set supersedesId to correct it`]);
      }
    }

    const rateId = deps.ids.newId();
    await tx.rates.add({
      id: rateId,
      base: params.base,
      quote: params.quote,
      rate: d(params.rate),
      effectiveAt: params.effectiveAt,
      source: params.source,
      sourceType: params.sourceType,
      ...(params.supersedesId !== undefined && { supersedesId: params.supersedesId }),
    });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "RATE_ADDED",
      entityType: "exchange_rate",
      entityId: rateId,
      after: { base: params.base, quote: params.quote, rate: params.rate, effectiveAt: params.effectiveAt, source: params.source, sourceType: params.sourceType, supersedesId: params.supersedesId },
    });
    return { rateId };
  });
}
