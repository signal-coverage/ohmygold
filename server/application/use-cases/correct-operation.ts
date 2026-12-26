import { z } from "zod";
import { refusingBelowZero } from "@/server/application/below-zero";
import { commandPayload, parsePostCommand, requireUuidAccountIds, type PostCommand } from "@/server/application/commands";
import { IdempotencyConflictError, LedgerNotFoundError, OperationNotFoundError, StoreInvariantError } from "@/server/application/errors";
import type { Actor, LedgerRecord, LedgerTx } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay, postInTx } from "@/server/application/use-cases/post-in-tx";
import { reverseInTx } from "@/server/application/use-cases/reverse-in-tx";
import { dateOf, endOfDate } from "@/server/domain";

const schema = z.object({
  operationId: z.uuid(),
  reason: z.string().trim().min(1, "una corrección necesita un motivo").max(500),
});

export interface CorrectOperationInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  reason: string;
  /** The `PostCommand` that takes the original's place. Its idempotency key makes the whole call replay-safe. */
  replacement: unknown;
  /**
   * The replacement's category; without one it keeps the original's, if it is of the same type, and is refused if there is
   * none to keep. The original keeps its own, and so does its reversal.
   */
  categoryId?: string;
  /**
   * Date of the reversal. Defaults to the original's; if that one is locked, to the replacement's, never later than now.
   * The replacement keeps its command's.
   */
  reverseAt?: Date;
  /**
   * When the replacement's own date falls in a locked period, date it at the first open local day instead of refusing it
   * (the reversal of a locked original then lands there too). Off by default: a locked period stays locked unless the
   * caller says otherwise.
   */
  redateIfLocked?: boolean;
  /** Corrects even if the net effect leaves money below zero. */
  confirmed?: boolean;
}

export interface CorrectOperationResult {
  reversalOperationId: string;
  /** The replacement operation. */
  operationId: string;
  replayed: boolean;
}

/**
 * R2, R20: a correction is never an edit. It appends the mirror of the original and then the replacement
 * (`supersedesOperationId`), in one transaction with one audit row, so either both exist or neither does.
 */
export async function correctOperation(deps: UseCaseDeps, input: CorrectOperationInput): Promise<CorrectOperationResult> {
  const { operationId, reason } = parseInput(schema, input);
  const requested = parsePostCommand(input.replacement);
  requireUuidAccountIds(requested);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(input.ledgerId);
    // Redating is deterministic for a given lock date, so the stored payload (which carries the date) replays identically.
    const replacement = input.redateIfLocked ? redatedAfterLock(requested, ledger) : requested;
    return refusingBelowZero(tx, { deps, confirmed: input.confirmed === true }, (deps) =>
      correctInTx(tx, deps, {
        ledger,
        actor: input.actor,
        operationId,
        reason,
        idempotencyKey: requested.idempotencyKey,
        ...(input.categoryId !== undefined && { categoryId: input.categoryId }),
        ...(input.reverseAt !== undefined && { reverseAt: input.reverseAt }),
        replacementAt: replacement.effectiveAt,
        build: async () => replacement,
      }),
    );
  });
}

export interface CorrectInTxInput {
  ledger: LedgerRecord;
  actor: Actor;
  operationId: string;
  reason: string;
  reverseAt?: Date;
  /** Of the replacement, and so of the whole correction. */
  idempotencyKey: string;
  /** When the replacement is dated: it has to be known before `build` runs. */
  replacementAt: Date;
  /**
   * The replacement, which must carry `idempotencyKey`. Called once: after the reversal, so it can read the books without
   * the original, unless this is a replay.
   */
  build: () => Promise<PostCommand>;
  /** The replacement's category; see `CorrectOperationInput`. */
  categoryId?: string;
}

/** The body of `correctOperation`, for a caller that owns the write unit of work. It handles the replay and the audit row. */
export async function correctInTx(tx: LedgerTx, deps: UseCaseDeps, input: CorrectInTxInput): Promise<CorrectOperationResult> {
  const { ledger, operationId, reason, idempotencyKey, categoryId } = input;

  const prior = await tx.operations.byIdempotencyKey(idempotencyKey);
  if (prior) {
    await findReplay(tx, idempotencyKey, commandPayload(await input.build()), categoryId);
    // The key must belong to *this* correction, not to an unrelated post that happens to carry the same payload.
    if (prior.supersedesOperationId !== operationId) throw new IdempotencyConflictError(idempotencyKey);
    const reversal = await tx.operations.reversalOf(operationId);
    if (!reversal) throw new StoreInvariantError(`la corrección ${prior.id} reemplaza a ${operationId}, que no está anulada`);
    return { reversalOperationId: reversal.id, operationId: prior.id, replayed: true };
  }

  const original = await tx.operations.get(operationId);
  if (!original) throw new OperationNotFoundError(operationId);

  const reversed = await reverseInTx(tx, deps, {
    ledger,
    operationId,
    idempotencyKey: `reversal:${idempotencyKey}`,
    reason,
    replacementAt: input.replacementAt,
    ...(input.reverseAt !== undefined && { requestedEffectiveAt: input.reverseAt }),
  });
  const replacement = await input.build();
  // A correction that names no category leaves it as it was.
  const kept = categoryId === undefined && replacement.type === original.type ? await tx.categories.labelOf(operationId) : null;
  const posted = await postInTx(tx, deps, {
    ledger,
    command: replacement,
    ...(categoryId !== undefined && { categoryId }),
    ...(kept !== null && { keptCategoryId: kept }),
    supersedes: { operationId },
    // A correction of a correction still points at the very first record.
    original: { recordedAt: original.originalRecordedAt ?? original.recordedAt, createdBy: original.originalCreatedBy ?? original.createdBy },
  });
  await tx.audit.append({
    actorId: input.actor.userId,
    action: "OPERATION_CORRECTED",
    entityType: "operation",
    entityId: posted.operationId,
    before: { operationId, payload: original.payload },
    after: { reversalOperationId: reversed.reversalOperationId, reason, payload: commandPayload(replacement) },
  });
  return { reversalOperationId: reversed.reversalOperationId, operationId: posted.operationId, replayed: false };
}

/** The command dated at the first local day after the lock when its own date is locked; otherwise the command unchanged. */
function redatedAfterLock(command: PostCommand, ledger: { lockedThrough?: string }): PostCommand {
  if (ledger.lockedThrough === undefined) return command;
  if (dateOf(command.effectiveAt) > ledger.lockedThrough) return command;
  return { ...command, effectiveAt: new Date(endOfDate(ledger.lockedThrough).getTime() + 1) };
}
