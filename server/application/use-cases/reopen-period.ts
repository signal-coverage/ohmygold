import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger, requireOwner } from "@/server/application/use-cases/guards";

const schema = z.object({
  date: z.iso.date(),
  reason: z.string().trim().min(1, "reopening a period needs a reason").max(500),
});

/**
 * R12: moves the lock back to `date`, so entries after it can be posted again. OWNER only, always with a reason, and
 * audited with the lock before and after: reopening closed books is a deliberate act, never a side effect.
 */
export async function reopenPeriod(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; date: string; reason: string }): Promise<void> {
  const { date, reason } = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireOwner(tx, input.actor, "reopen a locked period");
    const ledger = await requireActiveLedger(tx, input.ledgerId);
    if (ledger.lockedThrough === undefined) throw new ValidationError(["the ledger has no locked period"]);
    if (date >= ledger.lockedThrough) throw new ValidationError([`date: must be earlier than the current lock date ${ledger.lockedThrough}`]);

    await tx.ledgers.update({ lockedThrough: date });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "PERIOD_REOPENED",
      entityType: "ledger",
      entityId: input.ledgerId,
      before: { lockedThrough: ledger.lockedThrough },
      after: { lockedThrough: date, reason },
    });
  });
}
