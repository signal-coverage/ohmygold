import type { PlannedPosting } from "@/server/domain/ledger/types";
import { newLot } from "@/server/domain/lots/lots";
import { type Decimal, roundHalfEven } from "@/server/domain/money/decimal";
import type { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { disposeAtCost } from "@/server/domain/rules/disposal";
import {
  consumptionsFor,
  exactPosting,
  finishEntry,
  impliedRate,
  requireAccount,
  requirePositive,
  spotRates,
} from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Conversion between two currencies (R1, R20, spec section 8). With V the executed functional value and C the
 * carrying cost of the out leg: Cr asset(from) at C, Dr FX Clearing(from) at V, Dr asset(to) at V (a new lot),
 * Cr FX Clearing(to) at V, and C - V to Realized FX (credit = gain).
 */
export function planConversion(
  ctx: PostingContext,
  p: {
    fromAccountId: string;
    toAccountId: string;
    from: Money;
    to: Money;
    executedFunctional?: Money;
  },
): PlannedEntry {
  const from = requireAccount(ctx, p.fromAccountId, ["ASSET"]);
  const to = requireAccount(ctx, p.toAccountId, ["ASSET"]);
  const fromCurrency = p.from.currency;
  const toCurrency = p.to.currency;
  if (fromCurrency.code === toCurrency.code) {
    throw new InvalidOperationError("Una conversión necesita dos monedas distintas; use una transferencia");
  }
  requirePositive(p.from, "El importe convertido");
  requirePositive(p.to, "El importe recibido");

  const functionalCode = ctx.functional.code;
  const rateOf = spotRates(ctx);
  const executed = executedValue(ctx, p, () => rateOf(fromCurrency.code).rate);

  const disposal = disposeAtCost(ctx, ctx.lots, from.id, p.from, executed);
  const postings: PlannedPosting[] = [
    disposal.creditPosting,
    leg(ctx, ctx.system.fxClearing(fromCurrency.code), p.from, executed, 1),
    leg(ctx, to.id, p.to, executed, 1),
    leg(ctx, ctx.system.fxClearing(toCurrency.code), p.to, executed, -1),
  ];
  if (disposal.fxPosting) postings.push(disposal.fxPosting);

  const consumptions = consumptionsFor(postings, disposal.creditPosting, disposal.consumptions);

  const lotsCreated =
    toCurrency.code === functionalCode
      ? []
      : [
          newLot({
            id: ctx.newId(),
            accountId: to.id,
            currency: toCurrency.code,
            acquiredAt: ctx.effectiveAt,
            qty: p.to.amount,
            costFunctional: executed,
            sourcePostingRef: "posting#2",
          }),
        ];
  return finishEntry(ctx, postings, lotsCreated, consumptions, [...disposal.lots, ...lotsCreated]);
}

/** V: the functional leg when there is one, else the stated executed value, else spot value of the out leg (looked up only then). */
function executedValue(
  ctx: PostingContext,
  p: { from: Money; to: Money; executedFunctional?: Money },
  fromSpotRate: () => Decimal,
): Decimal {
  if (p.from.currency.code === ctx.functional.code) return p.from.amount;
  if (p.to.currency.code === ctx.functional.code) return p.to.amount;
  if (p.executedFunctional) {
    if (p.executedFunctional.currency.code !== ctx.functional.code || !p.executedFunctional.isPositive()) {
      throw new InvalidOperationError("El valor de la operación debe ser un importe positivo en la moneda funcional");
    }
    return p.executedFunctional.amount;
  }
  return roundHalfEven(p.from.amount.times(fromSpotRate()), ctx.functional.scale);
}

/** One leg of the conversion valued at the executed functional amount, with an implied (DERIVED) rate. */
function leg(ctx: PostingContext, accountId: string, money: Money, executed: Decimal, sign: 1 | -1): PlannedPosting {
  const inFunctional = money.currency.code === ctx.functional.code;
  const rate = inFunctional ? identityRate(ctx.effectiveAt) : impliedRate(executed, money.amount, ctx.effectiveAt, "EXECUTED");
  return exactPosting(accountId, money.currency, money.amount.times(sign), executed.times(sign), rate);
}
