import { createHash } from "node:crypto";
import { NotAMemberError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { seedLedgerInTx } from "@/server/application/use-cases/create-ledger";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { listLedgers } from "@/server/application/use-cases/list-ledgers";
import { STARTER_WALLET, WALLET_OPENED_AT } from "@/server/application/wallet/consts";

/**
 * The starter wallet's ledger id: a version 8 UUID taken from a hash of the user id, so every attempt by one user aims at
 * the same ledger and the store's lock on that id lets only one of them create it.
 */
function starterLedgerId(userId: string): string {
  const hex = createHash("sha256").update(`ohmygold:starter-wallet:${userId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Gives `actor` a ready wallet when they have no ledger at all; otherwise writes nothing and answers with one they have
 * (`created: false`). Safe to call twice at once.
 */
export async function createStarterWallet(deps: UseCaseDeps, input: { actor: Actor }): Promise<{ ledgerId: string; created: boolean }> {
  const { actor } = input;
  const [existing] = await listLedgers(deps, { actor });
  if (existing) return { ledgerId: existing.id, created: false };

  const ledgerId = starterLedgerId(actor.userId);
  return deps.uow.run({ ledgerId, actor, mode: "create" }, async (tx) => {
    if (await tx.ledgers.get()) {
      if (!(await tx.members.get(actor.userId))) throw new NotAMemberError(actor.userId, ledgerId);
      return { ledgerId, created: false };
    }

    const { name, functionalCurrency, accounts } = STARTER_WALLET;
    await seedLedgerInTx(tx, deps, { ledgerId, actor, name, functionalCurrency });
    for (const account of accounts) {
      const accountId = deps.ids.newId();
      const after = { ...account, openedAt: WALLET_OPENED_AT };
      await tx.accounts.create({ id: accountId, ...after });
      await tx.audit.append({ actorId: actor.userId, action: "ACCOUNT_CREATED", entityType: "account", entityId: accountId, after });
    }
    return { ledgerId, created: true };
  });
}
