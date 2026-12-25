import type { Money } from "@/server/domain/money/money";
import { finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/** Transfer between own accounts in the same currency (R6): it never touches an INCOME or EXPENSE account. */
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

  return finishEntry(ctx, [posting(ctx, from.id, p.amount.negate()), posting(ctx, to.id, p.amount)]);
}
