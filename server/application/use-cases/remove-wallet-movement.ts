import { z } from "zod";
import { IdempotencyConflictError, LedgerNotFoundError, OperationNotFoundError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { reverseAuditedInTx } from "@/server/application/use-cases/reverse-operation";
import { WALLET_REASONS } from "@/server/application/wallet/consts";
import { reversalDateFor } from "@/server/application/wallet/reversal-date";

const schema = z.object({
  operationId: z.uuid(),
  idempotencyKey: z.string().min(1).max(200),
});

export interface RemoveWalletMovementInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  idempotencyKey: string;
}

/**
 * Annuls a movement: its reversal carries the movement's own date when it can, so the movement can be entered again.
 * That date depends on what happened since, so a replay is told by what the key reversed and not by the date.
 */
export async function removeWalletMovement(deps: UseCaseDeps, input: RemoveWalletMovementInput): Promise<{ reversalOperationId: string; replayed: boolean }> {
  const { operationId, idempotencyKey } = parseInput(schema, input);
  const { ledgerId, actor } = input;

  return deps.uow.run({ ledgerId, actor, mode: "write" }, async (tx) => {
    const prior = await tx.operations.byIdempotencyKey(idempotencyKey);
    if (prior) {
      if (prior.reversesOperationId !== operationId) throw new IdempotencyConflictError(idempotencyKey);
      return { reversalOperationId: prior.id, replayed: true };
    }

    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(ledgerId);
    const entry = await tx.entries.forOperation(operationId);
    if (!entry) throw new OperationNotFoundError(operationId);

    const requestedEffectiveAt = await reversalDateFor(tx, ledger, entry);
    const { reversalOperationId } = await reverseAuditedInTx(tx, deps, {
      ledger,
      actor,
      operationId,
      idempotencyKey,
      reason: WALLET_REASONS.annul,
      ...(requestedEffectiveAt !== undefined && { requestedEffectiveAt }),
    });
    return { reversalOperationId, replayed: false };
  });
}
