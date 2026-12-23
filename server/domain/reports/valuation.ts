import { RateNotFoundError, StaleRateError, lookupRate, type ExchangeRate, type RateOrigin } from "@/server/domain/rates/rates";
import { type Decimal, roundHalfEven } from "@/server/domain/money/decimal";
import type { UnvaluedReason } from "@/server/domain/reports/types";

/** Which rate source valued a report and how old a rate may be (R5): both are shown on the report. */
export interface ValuationPolicy {
  source: string;
  maxAgeMs: number;
}

export interface AppliedRate {
  rate: string;
  origin: RateOrigin;
  rateId?: string;
  effectiveAt: string;
}

export type Valued = { value: string; rate: AppliedRate } | { unvalued: UnvaluedReason };

/**
 * Converts `amount` of `from` into `to` at the latest usable rate at or before `at`, rounded half-even to `scale`.
 * A missing or stale rate is reported as `{unvalued}` instead of thrown, so a report can show the line and carry on.
 */
export function valueAmount(
  rates: readonly ExchangeRate[],
  amount: Decimal,
  from: string,
  to: string,
  at: Date,
  policy: ValuationPolicy,
  scale: number,
): Valued {
  try {
    const snapshot = lookupRate(rates, { base: from, quote: to, at, source: policy.source, maxAgeMs: policy.maxAgeMs });
    return {
      value: roundHalfEven(amount.times(snapshot.rate), scale).toFixed(scale),
      rate: {
        rate: snapshot.rate.toFixed(),
        origin: snapshot.origin,
        ...(snapshot.rateId !== undefined && { rateId: snapshot.rateId }),
        effectiveAt: snapshot.effectiveAt.toISOString(),
      },
    };
  } catch (error) {
    if (error instanceof RateNotFoundError) return { unvalued: "RATE_NOT_FOUND" };
    if (error instanceof StaleRateError) return { unvalued: "RATE_STALE" };
    throw error;
  }
}
