import { z } from "zod";
import { isCategoryType, type CategoryType } from "@/server/application/categories/consts";
import { AccountNotFoundError, ForbiddenError, LedgerNotFoundError, ValidationError } from "@/server/application/errors";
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

const CATEGORY_LIST_NAMES: Record<CategoryType, string> = { EXPENSE: "gastos", INCOME: "ingresos", TRANSFER: "transferencias", CONVERSION: "conversiones" };

/**
 * A movement of `type` may take only a category that exists, is in use and belongs to the list of that type. It is looked
 * up before anything is written with it: each store refuses an unknown one in its own way.
 */
export async function requireCategory(tx: LedgerTx, categoryId: string, type: string): Promise<void> {
  const refuse = (why: string): never => {
    throw new ValidationError([`categoryId: ${why}`]);
  };
  if (!isCategoryType(type)) return refuse("un saldo inicial o un ajuste no llevan categoría");
  const category = z.uuid().safeParse(categoryId).success ? await tx.categories.get(categoryId) : null;
  if (!category) return refuse("la categoría no existe");
  if (category.status === "DELETED") return refuse("la categoría fue eliminada");
  if (category.type !== type) return refuse(`debe ser una categoría de ${CATEGORY_LIST_NAMES[type]}`);
}

/** Owner-only actions: the unit of work already guarantees membership and write access, this narrows it to OWNER. */
export async function requireOwner(tx: LedgerTx, actor: Actor, what: string): Promise<void> {
  const member = await tx.members.get(actor.userId);
  if (member?.role !== "OWNER") throw new ForbiddenError(`solo un propietario puede ${what}`);
}
