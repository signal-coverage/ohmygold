import { z } from "zod";
import { positiveDecimal } from "@/server/application/commands";
import { IdempotencyConflictError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";
import { d } from "@/server/domain";

const schema = z
  .object({
    rateId: z.uuid().optional(),
    base: z.string().trim().min(1).max(16),
    quote: z.string().trim().min(1).max(16),
    rate: positiveDecimal,
    effectiveAt: z.date(),
    source: z.string().trim().min(1, "no puede estar vacío").max(60),
    sourceType: z.enum(["MANUAL", "IMPORTED", "API"]),
    supersedesId: z.uuid().optional(),
  })
  .refine((r) => r.base !== r.quote, { message: "las dos monedas deben ser distintas", path: ["quote"] });

export interface AddExchangeRateInput {
  ledgerId: string;
  actor: Actor;
  /** R15: a UUID the client generated before sending, so a retry cannot add the rate twice. Omit it to let the server choose. */
  rateId?: string;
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

/** Same id and same rate again returns the original with `replayed: true` and writes nothing; the same id for a different rate is an idempotency conflict. */
export async function addExchangeRate(deps: UseCaseDeps, input: AddExchangeRateInput): Promise<{ rateId: string; replayed: boolean }> {
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);

    if (params.rateId !== undefined) {
      const existing = (await tx.rates.all()).find((r) => r.id === params.rateId);
      if (existing) {
        const same =
          existing.base === params.base &&
          existing.quote === params.quote &&
          existing.rate.equals(params.rate) &&
          existing.effectiveAt.getTime() === params.effectiveAt.getTime() &&
          existing.source === params.source &&
          existing.sourceType === params.sourceType &&
          existing.supersedesId === params.supersedesId;
        if (!same) throw new IdempotencyConflictError(params.rateId);
        return { rateId: existing.id, replayed: true };
      }
    }

    const known = new Set((await tx.currencies.all()).map((c) => c.code));
    const unknown = [params.base, params.quote].filter((code) => !known.has(code));
    if (unknown.length > 0) throw new ValidationError(unknown.map((code) => `currency: "${code}" no es una moneda conocida`));

    const pair = await tx.rates.candidates(params.base, params.quote, FAR_FUTURE);
    const superseded = new Set(pair.flatMap((r) => (r.supersedesId ? [r.supersedesId] : [])));
    const samePair = (r: { base: string; quote: string; source: string }) => r.base === params.base && r.quote === params.quote && r.source === params.source;

    if (params.supersedesId !== undefined) {
      const target = pair.find((r) => r.id === params.supersedesId && samePair(r));
      if (!target) throw new ValidationError([`supersedesId: no hay un tipo de cambio ${params.base}/${params.quote} de "${params.source}" con ese identificador`]);
      if (superseded.has(target.id)) throw new ValidationError(["supersedesId: ese tipo de cambio ya fue reemplazado"]);
    } else {
      const clash = pair.find((r) => samePair(r) && !superseded.has(r.id) && r.effectiveAt.getTime() === params.effectiveAt.getTime());
      if (clash) {
        throw new ValidationError([`ya existe un tipo de cambio ${params.base}/${params.quote} de "${params.source}" al ${params.effectiveAt.toISOString()}; indique supersedesId para corregirlo`]);
      }
    }

    const rateId = params.rateId ?? deps.ids.newId();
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
    return { rateId, replayed: false };
  });
}
