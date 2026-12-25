import { z } from "zod";
import { refusingBelowZero } from "@/server/application/below-zero";
import { commandPayload, parsePostCommand, positiveDecimal, type PostCommand } from "@/server/application/commands";
import type { DuplicateWarning } from "@/server/application/context";
import { AccountHasMovementsError, IdempotencyConflictError, LedgerNotFoundError, OperationNotFoundError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import type { AccountInfo, Actor, LedgerRecord, LedgerTx, OperationRecord } from "@/server/application/ports";
import { correctInTx } from "@/server/application/use-cases/correct-operation";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay } from "@/server/application/use-cases/post-in-tx";
import { postAuditedInTx } from "@/server/application/use-cases/post-operation";
import { SYSTEM_KEYS } from "@/server/application/system-keys";
import { isMoney } from "@/server/application/wallet/accounts";
import { OPENING_DESCRIPTION, WALLET_REASONS } from "@/server/application/wallet/consts";
import { liveEntries } from "@/server/application/wallet/live-entries";

const keyed = { idempotencyKey: z.string().min(1).max(200) };
const dated = {
  ...keyed,
  /** The movement this one takes the place of. */
  replaces: z.uuid().optional(),
  accountId: z.uuid(),
  amount: positiveDecimal,
  /** Stays text: the router parses with this schema and the use case parses again. */
  at: z.iso.datetime(),
  note: z.string().trim().max(500),
};

/** Amounts are in the currency of `accountId`. A `rate` is accepted and ignored. */
export const walletMovementSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...dated, kind: z.literal("EXPENSE"), categoryId: z.uuid() }),
  z.strictObject({ ...dated, kind: z.literal("INCOME"), categoryId: z.uuid(), rate: positiveDecimal.optional() }),
  z.strictObject({ ...dated, kind: z.literal("MOVE"), toAccountId: z.uuid(), categoryId: z.uuid(), received: positiveDecimal.optional() }),
  z.strictObject({ ...keyed, kind: z.literal("OPENING"), accountId: z.uuid(), amount: positiveDecimal, rate: positiveDecimal.optional() }),
]);

export type WalletMovementInput = z.input<typeof walletMovementSchema>;
type WalletMovement = z.output<typeof walletMovementSchema>;

export interface RecordWalletMovementInput {
  ledgerId: string;
  actor: Actor;
  /** Untrusted; see `walletMovementSchema`. */
  movement: unknown;
  /** Records it even if it leaves money below zero. */
  confirmed?: boolean;
}

export interface RecordWalletMovementResult {
  operationId: string;
  replayed: boolean;
  /** Possible duplicates of a new movement. Always empty for an edit, which would match the version it replaces. */
  warnings: DuplicateWarning[];
}

/** Records a movement of the wallet, or edits one. Unless `confirmed`, never one that leaves money below zero. */
export async function recordWalletMovement(deps: UseCaseDeps, input: RecordWalletMovementInput): Promise<RecordWalletMovementResult> {
  const movement = parseInput(walletMovementSchema, input.movement);
  const { ledgerId, actor } = input;
  const { idempotencyKey } = movement;
  const replaces = movement.kind === "OPENING" ? undefined : movement.replaces;
  // Every other movement is filed under a category, which the write path checks against the type it turns out to be.
  const categoryId = movement.kind === "OPENING" ? undefined : movement.categoryId;

  const write = async (tx: LedgerTx, frozen: UseCaseDeps): Promise<RecordWalletMovementResult> => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(ledgerId);

    if (replaces !== undefined) {
      const replaced = await tx.operations.get(replaces);
      if (!replaced) throw new OperationNotFoundError(replaces);
      const { operationId, replayed } = await correctInTx(tx, frozen, {
        ledger,
        actor,
        operationId: replaces,
        reason: WALLET_REASONS.edit,
        idempotencyKey,
        ...(categoryId !== undefined && { categoryId }),
        build: () => commandOf({ tx, ledger, replaced }, movement),
      });
      return { operationId, replayed, warnings: [] };
    }

    const command = await commandOf({ tx, ledger, replaced: null }, movement);
    const prior = await findReplay(tx, idempotencyKey, commandPayload(command), categoryId);
    if (prior) {
      // The same movement, but recorded as an edit of another one: not this request.
      if (prior.supersedesOperationId !== undefined) throw new IdempotencyConflictError(idempotencyKey);
      return { operationId: prior.id, replayed: true, warnings: [] };
    }
    // After the replay check: the request that set the balance is not refused for having done so.
    if (movement.kind === "OPENING") await requireNoMovements(tx, movement.accountId);
    const { operationId, warnings } = await postAuditedInTx(tx, frozen, { ledger, actor, command, ...(categoryId !== undefined && { categoryId }) });
    return { operationId, replayed: false, warnings };
  };

  return deps.uow.run({ ledgerId, actor, mode: "write" }, (tx) =>
    refusingBelowZero(tx, { deps, confirmed: input.confirmed === true }, (frozen) => write(tx, frozen)),
  );
}

/** A second opening balance would double the account's money. "Live" is what the home goes by to offer one. */
async function requireNoMovements(tx: LedgerTx, accountId: string): Promise<void> {
  const live = liveEntries(await tx.entries.all());
  if (live.some((entry) => entry.postings.some((p) => p.accountId === accountId))) throw new AccountHasMovementsError(accountId);
}

interface Books {
  tx: LedgerTx;
  ledger: LedgerRecord;
  /** The operation being edited; by the time the command is built it is reversed, unless this is a replay. */
  replaced: OperationRecord | null;
}

async function commandOf(books: Books, movement: WalletMovement): Promise<PostCommand> {
  const { tx, ledger, replaced } = books;
  const functional = ledger.functional.code;
  const accounts = new Map((await tx.accounts.info()).map((a) => [a.id, a]));
  const from = moneyAccount(accounts, "accountId", movement.accountId);
  const amount = { currency: from.currency, amount: movement.amount };

  if (movement.kind === "OPENING") {
    return parsePostCommand({
      type: "OPENING_BALANCE",
      idempotencyKey: movement.idempotencyKey,
      effectiveAt: `${from.openedAt}T00:00:00.000Z`,
      description: OPENING_DESCRIPTION,
      accountId: from.id,
      amount,
    });
  }

  const common = {
    idempotencyKey: movement.idempotencyKey,
    effectiveAt: movement.at,
    // The external reference is not carried over: it is unique in the ledger for good, so it stays with the replaced version.
    ...(replaced?.evidenceRef !== undefined && { evidenceRef: replaced.evidenceRef }),
  };

  if (movement.kind === "MOVE") {
    const to = moneyAccount(accounts, "toAccountId", movement.toAccountId);
    const move = { ...common, description: movement.note, fromAccountId: from.id, toAccountId: to.id };
    if (from.currency === to.currency) return parsePostCommand({ ...move, type: "TRANSFER", amount });
    if (from.currency !== functional && to.currency !== functional) {
      throw new ValidationError([`toAccountId: para cambiar ${from.currency} por ${to.currency} use Nueva operación`]);
    }
    if (movement.received === undefined) throw new ValidationError([`received: indique cuánto recibió en ${to.currency}`]);
    return parsePostCommand({ ...move, type: "CONVERSION", from: amount, to: { currency: to.currency, amount: movement.received } });
  }

  const lines = [{ accountId: await booksAccount(tx, movement.kind === "EXPENSE" ? SYSTEM_KEYS.expenses : SYSTEM_KEYS.income), amount }];
  return parsePostCommand({
    ...common,
    type: movement.kind,
    description: movement.note,
    assetAccountId: from.id,
    ...(movement.kind === "EXPENSE" ? { lines } : { incomeLines: lines }),
  });
}

/** One of the accounts every ledger owns. */
async function booksAccount(tx: LedgerTx, key: string): Promise<string> {
  const id = (await tx.accounts.systemKeys()).get(key);
  if (id === undefined) throw new StoreInvariantError(`the ledger has no system account "${key}"`);
  return id;
}

function moneyAccount(accounts: ReadonlyMap<string, AccountInfo>, field: string, id: string): AccountInfo & { currency: string } {
  const account = accounts.get(id);
  if (!account || !isMoney(account) || account.currency === undefined) throw new ValidationError([`${field}: debe ser una cuenta con dinero de este libro`]);
  return { ...account, currency: account.currency };
}
