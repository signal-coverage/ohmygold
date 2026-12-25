import type { Money } from "@/server/domain/money/money";
import { finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import { InvalidOperationError, type PlannedEntry, type PostingContext } from "@/server/domain/rules/types";

/** Balance adjustment (R23): asset against the Unreconciled Difference account, reason required. */
export function planAdjustment(
  ctx: PostingContext,
  p: { accountId: string; direction: "INCREASE" | "DECREASE"; amount: Money; reason: string },
): PlannedEntry {
  const account = requireAccount(ctx, p.accountId, ["ASSET"]);
  requirePositive(p.amount, "El importe del ajuste");
  if (p.reason.trim() === "") throw new InvalidOperationError("Un ajuste necesita un motivo");

  const change = p.direction === "INCREASE" ? p.amount : p.amount.negate();
  return finishEntry(ctx, [posting(ctx, account.id, change), posting(ctx, ctx.system.unreconciledDifference, change.negate())]);
}
