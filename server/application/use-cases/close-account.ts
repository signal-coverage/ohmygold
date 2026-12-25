import { z } from "zod";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireAccount, requireActiveLedger } from "@/server/application/use-cases/guards";
import { d, type Decimal } from "@/server/domain";
import { figureText } from "@/server/domain/money/number-format";

const schema = z.object({ accountId: z.uuid() });

/**
 * Closes an account so nothing more can be posted to it (R13). The account must be empty first (R9): a zero balance in
 * every currency, whatever its kind. Closing a closed account does nothing and leaves no audit row.
 */
export async function closeAccount(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor; accountId: string }): Promise<void> {
  const { accountId } = parseInput(schema, input);
  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const account = await requireAccount(tx, accountId);
    if (account.isSystem) throw new ValidationError(["accountId: las cuentas del sistema no se pueden cerrar"]);
    if (account.status === "CLOSED") return;

    const balances = new Map<string, Decimal>();
    for (const p of (await tx.entries.all()).flatMap((e) => e.postings)) {
      if (p.accountId === account.id) balances.set(p.currency.code, (balances.get(p.currency.code) ?? d("0")).plus(p.amount));
    }
    const held = [...balances].filter(([, balance]) => !balance.isZero()).map(([code, balance]) => `${figureText(balance.toFixed())} ${code}`);
    if (held.length > 0) throw new ValidationError([`accountId: la cuenta todavía tiene ${held.join(" y ")}; vacíela antes de cerrarla`]);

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
