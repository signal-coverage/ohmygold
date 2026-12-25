import { d } from "@/server/domain/money/decimal";
import { Money } from "@/server/domain/money/money";
import { currencyOf, finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

interface Line {
  accountId: string;
  amount: Money;
}

/**
 * Income (R22): Dr asset (net of deductions) / Cr income lines / Dr deduction (expense) lines.
 * Lines must be in the asset's currency; entry balancing is the single enforcement point.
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

  const gross = p.incomeLines.reduce((sum, l) => sum.plus(l.amount.amount), d("0"));
  const withheld = deductions.reduce((sum, l) => sum.plus(l.amount.amount), d("0"));
  const net = gross.minus(withheld);
  if (!net.greaterThan(0)) throw new InvalidOperationError("Los descuentos deben ser menores que el ingreso");

  return finishEntry(ctx, [
    posting(ctx, asset.id, Money.of(net, currencyOf(ctx, asset))),
    ...p.incomeLines.map((l) => posting(ctx, l.accountId, l.amount.negate())),
    ...deductions.map((l) => posting(ctx, l.accountId, l.amount)),
  ]);
}
