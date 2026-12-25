import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { currencyOf, finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Expense (R22): Dr expense lines / Cr asset for their total.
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

  const total = Money.of(
    p.lines.reduce((sum, l) => sum.plus(l.amount.amount), d("0")),
    currencyOf(ctx, asset),
  );
  return finishEntry(ctx, [...p.lines.map((l) => posting(ctx, l.accountId, l.amount)), posting(ctx, asset.id, total.negate())]);
}
