import type { Money } from "@/server/domain/money/money";
import { finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/**
 * Conversion between two currencies (R1): Cr asset(from) / Dr FX Clearing(from), and Dr asset(to) / Cr FX Clearing(to),
 * so each currency balances on its own. The rate is not stored: it is the two amounts.
 */
export function planConversion(
  ctx: PostingContext,
  p: { fromAccountId: string; toAccountId: string; from: Money; to: Money },
): PlannedEntry {
  const from = requireAccount(ctx, p.fromAccountId, ["ASSET"]);
  const to = requireAccount(ctx, p.toAccountId, ["ASSET"]);
  if (p.from.currency.code === p.to.currency.code) {
    throw new InvalidOperationError("Una conversión necesita dos monedas distintas; use una transferencia");
  }
  requirePositive(p.from, "El importe convertido");
  requirePositive(p.to, "El importe recibido");

  return finishEntry(ctx, [
    posting(ctx, from.id, p.from.negate()),
    posting(ctx, ctx.system.fxClearing(p.from.currency.code), p.from),
    posting(ctx, to.id, p.to),
    posting(ctx, ctx.system.fxClearing(p.to.currency.code), p.to.negate()),
  ]);
}
