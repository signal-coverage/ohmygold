import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";
import { toLocalDate } from "@/server/domain";

const schema = z.object({ date: z.iso.date() });

/**
 * R12: closes the books through `date` (a local date `YYYY-MM-DD`). The lock only moves forward and can name only a day
 * that has ended: locking today would refuse every posting and default-dated reversal of the rest of the day. Locking the
 * date it already has does nothing. Going back is `reopenPeriod`, an owner decision with a reason.
 */
export async function advanceLockedThrough(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; date: string }): Promise<void> {
  const { date } = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    const ledger = await requireActiveLedger(tx, input.ledgerId);
    const today = toLocalDate(deps.clock.now(), ledger.timezone);
    if (date >= today) throw new ValidationError([`date: ${date} has not ended yet (today is ${today} in ${ledger.timezone})`]);
    if (ledger.lockedThrough !== undefined) {
      if (date === ledger.lockedThrough) return;
      if (date < ledger.lockedThrough) throw new ValidationError([`date: the books are already locked through ${ledger.lockedThrough}; the lock only moves forward (use reopenPeriod to go back)`]);
    }

    await tx.ledgers.update({ lockedThrough: date });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "PERIOD_LOCKED",
      entityType: "ledger",
      entityId: input.ledgerId,
      before: { lockedThrough: ledger.lockedThrough ?? null },
      after: { lockedThrough: date },
    });
  });
}
