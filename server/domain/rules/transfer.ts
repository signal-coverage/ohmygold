import { type Lot, type LotTake, transferLots } from "@/server/domain/lots/lots";
import { type Decimal } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { consumptionsFor, exactPosting, finishEntry, impliedRate, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Transfer between own accounts in the same currency (R6): it never touches an INCOME or EXPENSE account.
 * Lots move with the units: the source account's lots are consumed FIFO and the destination account receives
 * lots with the same acquisition date and cost, so nothing is realized.
 */
export function planTransfer(
  ctx: PostingContext,
  p: {
    fromAccountId: string;
    toAccountId: string;
    amount: Money;
  },
): PlannedEntry {
  const from = requireAccount(ctx, p.fromAccountId, ["ASSET"]);
  const to = requireAccount(ctx, p.toAccountId, ["ASSET"]);
  if (from.id === to.id) throw new InvalidOperationError("Una transferencia necesita dos cuentas distintas");
  const currency = p.amount.currency;
  if (from.currency !== currency.code || to.currency !== currency.code) {
    throw new InvalidOperationError("Una transferencia no cambia de moneda; para eso use una conversión");
  }
  requirePositive(p.amount, "El importe de la transferencia");

  let lots = ctx.lots;
  let movedTakes: LotTake[] = [];
  const lotsCreated: Lot[] = [];

  const isFunctional = currency.code === ctx.functional.code;
  let cost: Decimal = p.amount.amount;
  if (!isFunctional) {
    const moved = transferLots(lots, {
      fromAccountId: from.id,
      toAccountId: to.id,
      currency: currency.code,
      qty: p.amount.amount,
      functional: ctx.functional,
      at: ctx.effectiveAt,
      newId: ctx.newId,
      sourcePostingRef: "posting#0",
    });
    cost = moved.totalCost;
    movedTakes = moved.consumptions;
    lotsCreated.push(...moved.created);
    lots = moved.lots;
  }
  const rate = isFunctional ? identityRate(ctx.effectiveAt) : impliedRate(cost, p.amount.amount, ctx.effectiveAt, "LOT_COST");
  const fromPosting = exactPosting(from.id, currency, p.amount.amount.negated(), cost.negated(), rate);
  const postings = [exactPosting(to.id, currency, p.amount.amount, cost, rate), fromPosting];
  return finishEntry(ctx, postings, lotsCreated, consumptionsFor(postings, fromPosting, movedTakes), [...lots]);
}
