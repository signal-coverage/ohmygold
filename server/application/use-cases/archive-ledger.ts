import { LedgerNotFoundError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireOwner } from "@/server/application/use-cases/guards";

/**
 * Makes the ledger read-only for good (R9): every write use case refuses an ARCHIVED ledger and nothing here undoes it.
 * OWNER only. Archiving an archived ledger does nothing and leaves no audit row.
 */
export async function archiveLedger(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<void> {
  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireOwner(tx, input.actor, "archivar un libro");
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(input.ledgerId);
    if (ledger.status === "ARCHIVED") return;

    await tx.ledgers.update({ status: "ARCHIVED" });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "LEDGER_ARCHIVED",
      entityType: "ledger",
      entityId: input.ledgerId,
      before: { status: "ACTIVE" },
      after: { status: "ARCHIVED" },
    });
  });
}
