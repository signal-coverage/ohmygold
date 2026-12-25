import type { Money } from "@/server/domain/money/money";
import { finishEntry, posting, requireAccount, requirePositive } from "@/server/domain/rules/helpers";
import type { PlannedEntry, PostingContext } from "@/server/domain/rules/types";

/** Opening balance (R21): Dr asset / Cr Opening Balances (mirrored for a liability). */
export function planOpeningBalance(ctx: PostingContext, p: { accountId: string; amount: Money }): PlannedEntry {
  const account = requireAccount(ctx, p.accountId, ["ASSET", "LIABILITY"]);
  requirePositive(p.amount, "El saldo inicial");

  const held = account.kind === "ASSET" ? p.amount : p.amount.negate();
  return finishEntry(ctx, [posting(ctx, account.id, held), posting(ctx, ctx.system.openingBalances, held.negate())]);
}
