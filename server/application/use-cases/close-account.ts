import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireAccount, requireActiveLedger } from "@/server/application/use-cases/guards";
import { d } from "@/server/domain";

/**
 * Closes an account so nothing more can be posted to it (R13). Balance-sheet accounts must be empty first: zero native
 * and functional balance and no open lot. Income, expense and equity accounts hold period results and may close any
 * time. Closing a closed account does nothing and leaves no audit row.
 */
export async function closeAccount(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; accountId: string }): Promise<void> {
  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const account = await requireAccount(tx, input.accountId);
    if (account.isSystem) throw new ValidationError(["accountId: system accounts cannot be closed"]);
    if (account.status === "CLOSED") return;

    if (account.kind === "ASSET" || account.kind === "LIABILITY") {
      const postings = (await tx.entries.all()).flatMap((e) => e.postings).filter((p) => p.accountId === account.id);
      const native = postings.reduce((sum, p) => sum.plus(p.amount), d("0"));
      const functional = postings.reduce((sum, p) => sum.plus(p.functionalAmount), d("0"));
      if (!native.isZero() || !functional.isZero()) {
        const held = account.currency === undefined ? native.toFixed() : `${native.toFixed()} ${account.currency}`;
        throw new ValidationError([`accountId: the account still holds ${held} (${functional.toFixed()} functional); empty it before closing`]);
      }
      const open = (await tx.lots.all()).filter((lot) => lot.accountId === account.id && !lot.voided && lot.qtyRemaining.greaterThan(0));
      if (open.length > 0) throw new ValidationError([`accountId: the account still has ${open.length} open lot(s); dispose of them before closing`]);
    }

    await tx.accounts.update(account.id, { status: "CLOSED" });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "ACCOUNT_CLOSED",
      entityType: "account",
      entityId: account.id,
      before: { status: "OPEN" },
      after: { status: "CLOSED" },
    });
  });
}
