import { newLot } from "@/server/domain/lots/lots";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { valuePosting } from "@/server/domain/ledger/valuation";
import { currencyOf, finishEntry, requireAccount, requirePositive, spotRates } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

interface Line {
  accountId: string;
  amount: Money;
}

/**
 * Income (R22): Dr asset (net of deductions) / Cr income lines / Dr deduction (expense) lines, all at one spot
 * valuation. Lines must be in the asset's currency; entry balancing is the single enforcement point.
 */
export function planIncome(
  ctx: PostingContext,
  p: { assetAccountId: string; incomeLines: readonly Line[]; deductionLines?: readonly Line[] },
): PlannedEntry {
  const asset = requireAccount(ctx, p.assetAccountId, ["ASSET"]);
  const deductions = p.deductionLines ?? [];
  if (p.incomeLines.length === 0) throw new InvalidOperationError("Un ingreso necesita al menos una línea de ingreso");
  for (const line of p.incomeLines) {
    requireAccount(ctx, line.accountId, ["INCOME"]);
    requirePositive(line.amount, "El importe del ingreso");
  }
  for (const line of deductions) {
    requireAccount(ctx, line.accountId, ["EXPENSE"]);
    requirePositive(line.amount, "El importe del descuento");
  }

  const assetCurrency = currencyOf(ctx, asset);
  const gross = p.incomeLines.reduce((sum, l) => sum.plus(l.amount.amount), d("0"));
  const withheld = deductions.reduce((sum, l) => sum.plus(l.amount.amount), d("0"));
  const net = gross.minus(withheld);
  if (!net.greaterThan(0)) throw new InvalidOperationError("Los descuentos deben ser menores que el ingreso");

  const rateOf = spotRates(ctx);
  const assetPosting = valuePosting({
    accountId: asset.id,
    amount: Money.of(net, assetCurrency),
    functional: ctx.functional,
    rate: rateOf(assetCurrency.code),
  });
  const postings = [
    assetPosting,
    ...p.incomeLines.map((l) =>
      valuePosting({ accountId: l.accountId, amount: l.amount.negate(), functional: ctx.functional, rate: rateOf(l.amount.currency.code) }),
    ),
    ...deductions.map((l) =>
      valuePosting({ accountId: l.accountId, amount: l.amount, functional: ctx.functional, rate: rateOf(l.amount.currency.code) }),
    ),
  ];

  const lotsCreated =
    assetCurrency.code === ctx.functional.code
      ? []
      : [
          newLot({
            id: ctx.newId(),
            accountId: asset.id,
            currency: assetCurrency.code,
            acquiredAt: ctx.effectiveAt,
            qty: net,
            costFunctional: assetPosting.functionalAmount,
            sourcePostingRef: "posting#0",
          }),
        ];
  return finishEntry(ctx, postings, lotsCreated, [], [...ctx.lots, ...lotsCreated]);
}
