import { z } from "zod";
import { LedgerNotFoundError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay, resultOfReplay } from "@/server/application/use-cases/post-in-tx";
import { reversalPayload, reverseInTx } from "@/server/application/use-cases/reverse-in-tx";

const schema = z.object({
  operationId: z.string().min(1),
  idempotencyKey: z.string().min(1).max(200),
  reason: z.string().trim().min(1, "a reversal needs a reason").max(500),
});

export interface ReverseOperationInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  idempotencyKey: string;
  reason: string;
  /** Explicit backdating; it must fall in an open period. Defaults to now (today in the ledger timezone). */
  effectiveAt?: Date;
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

    const reversed = await reverseInTx(tx, deps, { ledger, operationId, idempotencyKey, reason, ...(input.effectiveAt !== undefined && { requestedEffectiveAt: input.effectiveAt }) });
    const original = await tx.operations.get(operationId);
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "OPERATION_REVERSED",
      entityType: "operation",
      entityId: reversed.reversalOperationId,
      before: { operationId, type: original?.type, description: original?.description },
      after: { reversalOperationId: reversed.reversalOperationId, entryId: reversed.entryId, seq: reversed.seq, reason },
    });
    return { ...reversed, replayed: false };
  });
}
