import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireAccount, requireActiveLedger } from "@/server/application/use-cases/guards";
import { d } from "@/server/domain";
import { figureText } from "@/server/domain/money/number-format";

const schema = z.object({ accountId: z.uuid() });

/**
 * Closes an account so nothing more can be posted to it (R13). The account must be empty first (R9): zero native
 * and functional balance, whatever its kind, and no open lot. Closing a closed account does nothing and leaves no audit row.
 */
export async function closeAccount(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; accountId: string }): Promise<void> {
  const { accountId } = parseInput(schema, input);
  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const account = await requireAccount(tx, accountId);
    if (account.isSystem) throw new ValidationError(["accountId: las cuentas del sistema no se pueden cerrar"]);
    if (account.status === "CLOSED") return;

    {
      const postings = (await tx.entries.all()).flatMap((e) => e.postings).filter((p) => p.accountId === account.id);
      const native = postings.reduce((sum, p) => sum.plus(p.amount), d("0"));
      const functional = postings.reduce((sum, p) => sum.plus(p.functionalAmount), d("0"));
      if (!native.isZero() || !functional.isZero()) {
        const quantity = figureText(native.toFixed());
        const held = account.currency === undefined ? quantity : `${quantity} ${account.currency}`;
        throw new ValidationError([`accountId: la cuenta todavía tiene ${held} (${figureText(functional.toFixed())} en la moneda funcional); vacíela antes de cerrarla`]);
      }
      const open = (await tx.lots.all()).filter((lot) => lot.accountId === account.id && !lot.voided && lot.qtyRemaining.greaterThan(0));
      if (open.length > 0) throw new ValidationError([`accountId: la cuenta todavía tiene ${open.length} lote(s) abierto(s); consúmalos antes de cerrarla`]);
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
