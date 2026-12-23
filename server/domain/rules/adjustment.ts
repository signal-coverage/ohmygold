import { valuePosting } from "@/server/domain/ledger/valuation";
import { consumeFifo, newLot } from "@/server/domain/lots/lots";
import type { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { consumptionsFor, exactPosting, finishEntry, impliedRate, requireAccount, requirePositive, spotRates } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Balance adjustment (R23): asset against the Unreconciled Difference account, reason required.
 * INCREASE is valued at spot (and creates a lot); DECREASE is taken at carrying cost, never realizing FX.
 */
export function planAdjustment(
  ctx: PostingContext,
  p: { accountId: string; direction: "INCREASE" | "DECREASE"; amount: Money; reason: string },
): PlannedEntry {
  const account = requireAccount(ctx, p.accountId, ["ASSET"]);
  requirePositive(p.amount, "El importe del ajuste");
  if (p.reason.trim() === "") throw new InvalidOperationError("Un ajuste necesita un motivo");

  const { currency } = p.amount;
  const qty = p.amount.amount;
  const unreconciled = ctx.system.unreconciledDifference;
  const inFunctional = currency.code === ctx.functional.code;

  if (p.direction === "INCREASE") {
    const asset = valuePosting({ accountId: account.id, amount: p.amount, functional: ctx.functional, rate: spotRates(ctx)(currency.code) });
    const counter = exactPosting(unreconciled, currency, qty.negated(), asset.functionalAmount.negated(), asset.rate);
    const lotsCreated = inFunctional
      ? []
      : [
          newLot({
            id: ctx.newId(),
            accountId: account.id,
            currency: currency.code,
            acquiredAt: ctx.effectiveAt,
            qty,
            costFunctional: asset.functionalAmount,
            sourcePostingRef: "posting#0",
          }),
        ];
    return finishEntry(ctx, [asset, counter], lotsCreated, [], [...ctx.lots, ...lotsCreated]);
  }

  const fifo = inFunctional ? undefined : consumeFifo(ctx.lots, account.id, currency.code, qty, ctx.functional, ctx.effectiveAt);
  const cost = fifo ? fifo.totalCost : qty;
  const rate = fifo ? impliedRate(cost, qty, ctx.effectiveAt, "LOT_COST") : identityRate(ctx.effectiveAt);
  const postings = [
    exactPosting(account.id, currency, qty.negated(), cost.negated(), rate),
    exactPosting(unreconciled, currency, qty, cost, rate),
  ];
  return finishEntry(ctx, postings, [], fifo ? consumptionsFor(postings, postings[0], fifo.consumptions) : [], fifo ? fifo.lots : [...ctx.lots]);
}
