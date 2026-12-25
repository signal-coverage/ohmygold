import { z } from "zod";
import { refusingBelowZero } from "@/server/application/below-zero";
import { LedgerNotFoundError } from "@/server/application/errors";
import type { Actor, LedgerRecord, LedgerTx } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay, resultOfReplay } from "@/server/application/use-cases/post-in-tx";
import { reversalPayload, reverseInTx, type ReversedOperation } from "@/server/application/use-cases/reverse-in-tx";

const schema = z.object({
  operationId: z.uuid(),
  idempotencyKey: z.string().min(1).max(200),
  reason: z.string().trim().min(1, "una anulación necesita un motivo").max(500),
});

export interface ReverseOperationInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  idempotencyKey: string;
  reason: string;
  /** Another date, in an open period. Defaults to the original's, or to now on the caller's wall clock if that one is locked. */
  effectiveAt?: Date;
  /** Annuls even if it leaves money below zero. */
  confirmed?: boolean;
}

export interface ReverseOperationResult {
  reversalOperationId: string;
  entryId: string;
  seq: number;
  replayed: boolean;
}

/** R2, R12, R20: appends the exact mirror of an operation. Nothing is ever edited or deleted. */
export async function reverseOperation(deps: UseCaseDeps, input: ReverseOperationInput): Promise<ReverseOperationResult> {
  const { operationId, idempotencyKey, reason } = parseInput(schema, input);
  const payload = reversalPayload({ reversesOperationId: operationId, reason, ...(input.effectiveAt !== undefined && { requestedEffectiveAt: input.effectiveAt }) });

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    const prior = await findReplay(tx, idempotencyKey, payload);
    if (prior) {
      const { operationId: reversalOperationId, entryId, seq } = await resultOfReplay(tx, prior);
      return { reversalOperationId, entryId, seq, replayed: true };
    }

    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(input.ledgerId);

    const reversed = await refusingBelowZero(tx, { now: deps.clock.wallNow(), confirmed: input.confirmed === true }, () =>
      reverseAuditedInTx(tx, deps, {
        ledger,
        actor: input.actor,
        operationId,
        idempotencyKey,
        reason,
        ...(input.effectiveAt !== undefined && { requestedEffectiveAt: input.effectiveAt }),
      }),
    );
    return { ...reversed, replayed: false };
  });
}

/** Reverses an operation with its audit row, for a caller that owns the write unit of work and has ruled out a replay. */
export async function reverseAuditedInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledger: LedgerRecord; actor: Actor; operationId: string; idempotencyKey: string; reason: string; requestedEffectiveAt?: Date },
): Promise<ReversedOperation> {
  const { actor, ...request } = input;
  const reversed = await reverseInTx(tx, deps, request);
  const original = await tx.operations.get(request.operationId);
  await tx.audit.append({
    actorId: actor.userId,
    action: "OPERATION_REVERSED",
    entityType: "operation",
    entityId: reversed.reversalOperationId,
    before: { operationId: request.operationId, type: original?.type, description: original?.description },
    after: { reversalOperationId: reversed.reversalOperationId, entryId: reversed.entryId, seq: reversed.seq, reason: request.reason },
  });
  return reversed;
}
