import { AccountNotFoundError, ForbiddenError, LedgerNotFoundError } from "@/server/application/errors";
import type { Actor, LedgerRecord, LedgerTx } from "@/server/application/ports";
import { LedgerArchivedError, type Account } from "@/server/domain";

/** The scope's ledger for a write use case: it must exist and must not be archived (ARCHIVED is final for writes). */
export async function requireActiveLedger(tx: LedgerTx, ledgerId: string): Promise<LedgerRecord> {
  const ledger = await tx.ledgers.get();
  if (!ledger) throw new LedgerNotFoundError(ledgerId);
  if (ledger.status === "ARCHIVED") throw new LedgerArchivedError();
  return ledger;
}

export async function requireAccount(tx: LedgerTx, accountId: string): Promise<Account> {
  const account = (await tx.accounts.all()).find((a) => a.id === accountId);
  if (!account) throw new AccountNotFoundError(accountId);
  return account;
}

/** Owner-only actions: the unit of work already guarantees membership and write access, this narrows it to OWNER. */
export async function requireOwner(tx: LedgerTx, actor: Actor, what: string): Promise<void> {
  const member = await tx.members.get(actor.userId);
  if (member?.role !== "OWNER") throw new ForbiddenError(`solo un propietario puede ${what}`);
}
