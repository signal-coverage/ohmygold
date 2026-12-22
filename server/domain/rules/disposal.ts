import type { PlannedPosting } from "@/server/domain/ledger/types";
import { type Lot, type LotTake, consumeFifo } from "@/server/domain/lots/lots";
import { type Decimal } from "@/server/domain/money/decimal";
import type { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { exactPosting, impliedRate } from "@/server/domain/rules/helpers";
import type { PostingContext } from "@/server/domain/rules/types";

export interface Disposal {
  /** Credit to the asset at carrying cost. */
  creditPosting: PlannedPosting;
  /** Realized FX against the spot value; absent when cost equals spot. */
  fxPosting?: PlannedPosting;
  /** Not yet tied to a posting: the caller knows where `creditPosting` lands in the entry (see `consumptionsFor`). */
  consumptions: LotTake[];
  lots: Lot[];
}

/**
 * R20: credits `qty` of an asset at its carrying cost (FIFO) and books cost minus spot to Realized FX
 * (gain as a credit, loss as a debit). A functional-currency asset has cost = amount and no FX.
 */
export function disposeAtCost(
  ctx: PostingContext,
  lots: readonly Lot[],
  assetAccountId: string,
  qty: Money,
  spotFunctional: Decimal,
): Disposal {
  const { currency } = qty;
  if (currency.code === ctx.functional.code) {
    return {
      creditPosting: exactPosting(assetAccountId, currency, qty.amount.negated(), qty.amount.negated(), identityRate(ctx.effectiveAt)),
      consumptions: [],
      lots: [...lots],
    };
  }

  const fifo = consumeFifo(lots, assetAccountId, currency.code, qty.amount, ctx.functional, ctx.effectiveAt);
  const creditPosting = exactPosting(
    assetAccountId,
    currency,
    qty.amount.negated(),
    fifo.totalCost.negated(),
    impliedRate(fifo.totalCost, qty.amount, ctx.effectiveAt, "LOT_COST"),
  );

  const fx = fifo.totalCost.minus(spotFunctional);
  let fxPosting: PlannedPosting | undefined;
  if (!fx.isZero()) {
    const accountId = fx.isNegative() ? ctx.system.realizedFxGain : ctx.system.realizedFxLoss;
    fxPosting = exactPosting(accountId, ctx.functional, fx, fx, identityRate(ctx.effectiveAt));
  }
  return { creditPosting, fxPosting, consumptions: fifo.consumptions, lots: fifo.lots };
}
