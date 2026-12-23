import { valuePosting } from "@/server/domain/ledger/valuation";
import { type Lot, type LotConsumption, type LotTake, transferLots } from "@/server/domain/lots/lots";
import { type Decimal } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { disposeAtCost } from "@/server/domain/rules/disposal";
import { consumptionsFor, exactPosting, finishEntry, impliedRate, requireAccount, requirePositive, spotRates } from "@/server/domain/rules/helpers";
import type { PlannedPosting } from "@/server/domain/ledger/types";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Transfer between own accounts in the same currency (R6): no INCOME/EXPENSE except an optional fee line.
 * Lots move with the units: the source account's lots are consumed FIFO and the destination account receives
 * lots with the same acquisition date and cost, so nothing is realized. A fee is disposed of first, so the
 * transferred quantity is taken from the lots that remain.
 */
export function planTransfer(
  ctx: PostingContext,
  p: {
    fromAccountId: string;
    toAccountId: string;
    amount: Money;
    fee?: { amount: Money; expenseAccountId: string };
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
  if (p.fee && p.fee.amount.currency.code !== currency.code) {
    throw new InvalidOperationError("La comisión de una transferencia debe estar en la moneda transferida");
  }

  const postings = [];
  let lots = ctx.lots;
  let feeTakes: { posting: PlannedPosting; takes: LotTake[] } | undefined;
  let movedTakes: LotTake[] = [];
  const lotsCreated: Lot[] = [];

  if (p.fee) {
    requireAccount(ctx, p.fee.expenseAccountId, ["EXPENSE"]);
    requirePositive(p.fee.amount, "El importe de la comisión");
    const expense = valuePosting({
      accountId: p.fee.expenseAccountId,
      amount: p.fee.amount,
      functional: ctx.functional,
      rate: spotRates(ctx)(p.fee.amount.currency.code),
    });
    const disposal = disposeAtCost(ctx, lots, from.id, p.fee.amount, expense.functionalAmount);
    postings.push(expense, disposal.creditPosting, ...(disposal.fxPosting ? [disposal.fxPosting] : []));
    feeTakes = { posting: disposal.creditPosting, takes: disposal.consumptions };
    lots = disposal.lots;
  }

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
      sourcePostingRef: "posting#" + postings.length,
    });
    cost = moved.totalCost;
    movedTakes = moved.consumptions;
    lotsCreated.push(...moved.created);
    lots = moved.lots;
  }
  const rate = isFunctional ? identityRate(ctx.effectiveAt) : impliedRate(cost, p.amount.amount, ctx.effectiveAt, "LOT_COST");
  const fromPosting = exactPosting(from.id, currency, p.amount.amount.negated(), cost.negated(), rate);
  postings.push(exactPosting(to.id, currency, p.amount.amount, cost, rate), fromPosting);
  const consumptions: LotConsumption[] = [
    ...(feeTakes ? consumptionsFor(postings, feeTakes.posting, feeTakes.takes) : []),
    ...consumptionsFor(postings, fromPosting, movedTakes),
  ];
  return finishEntry(ctx, postings, lotsCreated, consumptions, [...lots]);
}
