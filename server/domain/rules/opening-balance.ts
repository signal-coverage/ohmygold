import { newLot } from "@/server/domain/lots/lots";
import { roundHalfEven } from "@/server/domain/money/decimal";
import type { Money } from "@/server/domain/money/money";
import { identityRate } from "@/server/domain/rates/rates";
import { exactPosting, finishEntry, impliedRate, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

export type OpeningCost = { kind: "EXPLICIT"; functional: Money } | { kind: "ASSUMED_AT_MARKET" };

/**
 * Opening balance (R21): Dr asset / Cr Opening Balances (mirrored for a liability).
 * A non-functional balance needs its functional cost, which becomes the first lot.
 */
export function planOpeningBalance(
  ctx: PostingContext,
  p: { accountId: string; amount: Money; cost?: OpeningCost },
): PlannedEntry {
  const account = requireAccount(ctx, p.accountId, ["ASSET", "LIABILITY"]);
  requirePositive(p.amount, "El saldo inicial");

  const currency = p.amount.currency;
  const qty = p.amount.amount;
  let functionalAmount = qty;
  let rate = identityRate(ctx.effectiveAt);

  if (currency.code !== ctx.functional.code) {
    if (!p.cost) {
      throw new InvalidOperationError(`Un saldo inicial en ${currency.code} necesita su costo en moneda funcional o usar el del mercado`);
    }
    if (p.cost.kind === "EXPLICIT") {
      if (p.cost.functional.currency.code !== ctx.functional.code || !p.cost.functional.isPositive()) {
        throw new InvalidOperationError("El costo indicado debe ser un importe positivo en la moneda funcional");
      }
      functionalAmount = p.cost.functional.amount;
      rate = impliedRate(functionalAmount, qty, ctx.effectiveAt, "EXPLICIT_COST");
    } else {
      rate = ctx.resolveRate({ base: currency.code, quote: ctx.functional.code });
      functionalAmount = roundHalfEven(qty.times(rate.rate), ctx.functional.scale);
    }
  }

  const sign = account.kind === "ASSET" ? 1 : -1;
  const postings = [
    exactPosting(account.id, currency, qty.times(sign), functionalAmount.times(sign), rate),
    exactPosting(ctx.system.openingBalances, currency, qty.times(-sign), functionalAmount.times(-sign), rate),
  ];

  const createsLot = account.kind === "ASSET" && currency.code !== ctx.functional.code;
  const lotsCreated = createsLot
    ? [
        newLot({
          id: ctx.newId(),
          accountId: account.id,
          currency: currency.code,
          acquiredAt: ctx.effectiveAt,
          qty,
          costFunctional: functionalAmount,
          sourcePostingRef: "posting#0",
        }),
      ]
    : [];
  return finishEntry(ctx, postings, lotsCreated, [], [...ctx.lots, ...lotsCreated]);
}
