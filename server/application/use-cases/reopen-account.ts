import { z } from "zod";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireAccount, requireActiveLedger } from "@/server/application/use-cases/guards";

const schema = z.object({ accountId: z.uuid() });

/** Lets a closed account take postings again. Reopening an open account does nothing and leaves no audit row. */
export async function reopenAccount(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; accountId: string }): Promise<void> {
  const { accountId } = parseInput(schema, input);
  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const account = await requireAccount(tx, accountId);
    if (account.status === "OPEN") return;

    await tx.accounts.update(account.id, { status: "OPEN" });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "ACCOUNT_REOPENED",
      entityType: "account",
      entityId: account.id,
      before: { status: "CLOSED" },
      after: { status: "OPEN" },
    });
  });
}
