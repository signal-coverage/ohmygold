import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";

const schema = z.object({
  ledgerId: z.string().min(1),
  actor: z.object({ userId: z.string().min(1) }),
  currency: z.string().min(1).max(16).nullable(),
});

/**
 * The caller's own preferred reporting currency (`null` clears it). Any member may set it, a VIEWER and an archived ledger
 * included: it is a presentation setting, so it takes a write transaction but no ledger lock, no audit row and no journal entry (R8).
 */
export async function setDisplayCurrency(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; currency: string | null }): Promise<void> {
  const { ledgerId, actor, currency } = parseInput(schema, input);
  await deps.uow.run({ ledgerId, actor, mode: "member" }, async (tx) => {
    if (currency !== null && !(await tx.currencies.all()).some((c) => c.code === currency)) {
      throw new ValidationError([`currency: ${currency} is not a currency of this ledger`]);
    }
    await tx.members.setDisplayCurrency(actor.userId, currency);
  });
}
