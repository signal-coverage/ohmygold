import { z } from "zod";
import { commandPayload, parsePostCommand, requireUuidAccountIds, type PostCommand } from "@/server/application/commands";
import { IdempotencyConflictError, LedgerNotFoundError, OperationNotFoundError, StoreInvariantError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay, postInTx } from "@/server/application/use-cases/post-in-tx";
import { reverseInTx } from "@/server/application/use-cases/reverse-in-tx";
import { endOfLocalDate, toLocalDate } from "@/server/domain";

const schema = z.object({
  operationId: z.uuid(),
  reason: z.string().trim().min(1, "a correction needs a reason").max(500),
});

export interface CorrectOperationInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  reason: string;
  /** The `PostCommand` that takes the original's place. Its idempotency key makes the whole call replay-safe. */
  replacement: unknown;
  /** Date of the reversal; defaults to now. The replacement keeps the date its own command carries. */
  reverseAt?: Date;
  /**
   * When the replacement's own date falls in a locked period, date it at the first open local day instead of refusing it
   * (the reversal already lands today). Off by default: a locked period stays locked unless the caller says otherwise.
   */
  redateIfLocked?: boolean;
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
    const payload = commandPayload(replacement);

    const prior = await findReplay(tx, replacement.idempotencyKey, payload);
    if (prior) {
      // The key must belong to *this* correction, not to an unrelated post that happens to carry the same payload.
      if (prior.supersedesOperationId !== operationId) throw new IdempotencyConflictError(replacement.idempotencyKey);
      const reversal = await tx.operations.reversalOf(operationId);
      if (!reversal) throw new StoreInvariantError(`correction ${prior.id} supersedes ${operationId}, which is not reversed`);
      return { reversalOperationId: reversal.id, operationId: prior.id, replayed: true };
    }

    const original = await tx.operations.get(operationId);
    if (!original) throw new OperationNotFoundError(operationId);

    const reversed = await reverseInTx(tx, deps, {
      ledger,
      operationId,
      idempotencyKey: `reversal:${replacement.idempotencyKey}`,
      reason,
      ...(input.reverseAt !== undefined && { requestedEffectiveAt: input.reverseAt }),
    });
    const posted = await postInTx(tx, deps, {
      ledger,
      command: replacement,
      supersedes: {
        operationId,
        // A correction of a correction still points at the very first record.
        originalRecordedAt: original.originalRecordedAt ?? original.recordedAt,
        originalCreatedBy: original.originalCreatedBy ?? original.createdBy,
      },
    });

    await tx.audit.append({
      actorId: input.actor.userId,
      action: "OPERATION_CORRECTED",
      entityType: "operation",
      entityId: posted.operationId,
      before: { operationId, payload: original.payload },
      after: { reversalOperationId: reversed.reversalOperationId, reason, payload },
    });
    return { reversalOperationId: reversed.reversalOperationId, operationId: posted.operationId, replayed: false };
  });
}

/** The command dated at the first local day after the lock when its own date is locked; otherwise the command unchanged. */
function redatedAfterLock(command: PostCommand, ledger: { lockedThrough?: string; timezone: string }): PostCommand {
  if (ledger.lockedThrough === undefined) return command;
  if (toLocalDate(command.effectiveAt, ledger.timezone) > ledger.lockedThrough) return command;
  return { ...command, effectiveAt: new Date(endOfLocalDate(ledger.lockedThrough, ledger.timezone).getTime() + 1) };
}
