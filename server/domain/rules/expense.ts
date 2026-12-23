import { valuePosting } from "@/server/domain/ledger/valuation";
import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { disposeAtCost } from "@/server/domain/rules/disposal";
import { consumptionsFor, currencyOf, finishEntry, requireAccount, requirePositive, spotRates } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Expense (R20, R22): Dr expense lines at spot / Cr asset at carrying cost; the difference goes to Realized FX.
 * Lines are expected in the asset's currency; entry balancing enforces it.
 */
export function planExpense(
  ctx: PostingContext,
  p: { assetAccountId: string; lines: readonly { accountId: string; amount: Money }[] },
): PlannedEntry {
  const asset = requireAccount(ctx, p.assetAccountId, ["ASSET"]);
  if (p.lines.length === 0) throw new InvalidOperationError("Un gasto necesita al menos una línea");
  for (const line of p.lines) {
    requireAccount(ctx, line.accountId, ["EXPENSE"]);
    requirePositive(line.amount, "El importe del gasto");
  }

  const assetCurrency = currencyOf(ctx, asset);
  const rateOf = spotRates(ctx);
  const expensePostings = p.lines.map((l) =>
    valuePosting({ accountId: l.accountId, amount: l.amount, functional: ctx.functional, rate: rateOf(l.amount.currency.code) }),
  );
  const spot = expensePostings.reduce((sum, posting) => sum.plus(posting.functionalAmount), d("0"));
  const total = Money.of(
    p.lines.reduce((sum, l) => sum.plus(l.amount.amount), d("0")),
    assetCurrency,
  );

  const disposal = disposeAtCost(ctx, ctx.lots, asset.id, total, spot);
  const postings = [...expensePostings, disposal.creditPosting, ...(disposal.fxPosting ? [disposal.fxPosting] : [])];
  return finishEntry(ctx, postings, [], consumptionsFor(postings, disposal.creditPosting, disposal.consumptions), disposal.lots);
}
