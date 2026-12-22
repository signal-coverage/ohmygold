import { DomainError } from "@/server/domain/errors";
import { type Decimal, type DecimalInput, d, roundHalfEven } from "@/server/domain/money/decimal";

export type RateOrigin = "TABLE" | "USER_OVERRIDE" | "DERIVED";

export interface ExchangeRate {
  id: string;
  base: string;
  quote: string;
  /** Units of `quote` per 1 unit of `base`. */
  rate: Decimal;
  effectiveAt: Date;
  source: string;
  sourceType: "MANUAL" | "IMPORTED" | "API";
  supersedesId?: string;
  createdAt: Date;
}

export interface RateSnapshot {
  rate: Decimal;
  source: string;
  rateId?: string;
  effectiveAt: Date;
  origin: RateOrigin;
}

export interface RateQuery {
  base: string;
  quote: string;
  at: Date;
  source: string;
  maxAgeMs: number;
}

export class RateNotFoundError extends DomainError {
  constructor(q: RateQuery) {
    super("RATE_NOT_FOUND", `No ${q.source} rate for ${q.base}/${q.quote} at or before ${q.at.toISOString()}`);
  }
}

export class StaleRateError extends DomainError {
  constructor(q: RateQuery, effectiveAt: Date) {
    super("RATE_STALE", `Latest ${q.source} rate for ${q.base}/${q.quote} is from ${effectiveAt.toISOString()}, older than allowed`);
  }
}

export class InvalidRateError extends DomainError {
  constructor(message: string) {
    super("RATE_INVALID", message);
  }
}

const INVERSE_SCALE = 18;

export function identityRate(at: Date): RateSnapshot {
  return { rate: d("1"), source: "IDENTITY", effectiveAt: at, origin: "TABLE" };
}

export function overrideRate(input: { rate: DecimalInput; at: Date; source: string; reason: string }): RateSnapshot {
  const rate = d(input.rate);
  if (!rate.greaterThan(0)) throw new InvalidRateError("A rate must be greater than zero");
  if (input.reason.trim() === "") throw new InvalidRateError("A rate override requires a reason");
  return { rate, source: input.source, effectiveAt: input.at, origin: "USER_OVERRIDE" };
}

function latestUsable(rates: readonly ExchangeRate[], superseded: ReadonlySet<string>, base: string, quote: string, q: RateQuery) {
  return rates
    .filter(
      (r) =>
        r.base === base &&
        r.quote === quote &&
        r.source === q.source &&
        r.effectiveAt.getTime() <= q.at.getTime() &&
        !superseded.has(r.id),
    )
    .sort((a, b) => b.effectiveAt.getTime() - a.effectiveAt.getTime() || b.createdAt.getTime() - a.createdAt.getTime())[0];
}

/** R5: latest usable rate at or before `q.at` from one source. Never future, never silently stale, never triangulated. */
export function lookupRate(rates: readonly ExchangeRate[], q: RateQuery): RateSnapshot {
  if (q.base === q.quote) return identityRate(q.at);
  const superseded = new Set(rates.flatMap((r) => (r.supersedesId ? [r.supersedesId] : [])));

  const direct = latestUsable(rates, superseded, q.base, q.quote, q);
  const inverse = direct ? undefined : latestUsable(rates, superseded, q.quote, q.base, q);
  const found = direct ?? inverse;
  if (!found) throw new RateNotFoundError(q);
  if (q.at.getTime() - found.effectiveAt.getTime() > q.maxAgeMs) throw new StaleRateError(q, found.effectiveAt);

  if (direct) {
    return { rate: direct.rate, source: direct.source, rateId: direct.id, effectiveAt: direct.effectiveAt, origin: "TABLE" };
  }
  return {
    rate: roundHalfEven(d("1").dividedBy(found.rate), INVERSE_SCALE),
    source: found.source,
    rateId: found.id,
    effectiveAt: found.effectiveAt,
    origin: "DERIVED",
  };
}
