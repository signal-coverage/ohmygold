import { z } from "zod";
import { refusingBelowZero } from "@/server/application/below-zero";
import { IdempotencyConflictError, LedgerNotFoundError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { reverseAuditedInTx } from "@/server/application/use-cases/reverse-operation";
import { WALLET_REASONS } from "@/server/application/wallet/consts";

const schema = z.object({
  operationId: z.uuid(),
  idempotencyKey: z.string().min(1).max(200),
});

export interface RemoveWalletMovementInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  idempotencyKey: string;
  /** Annuls even if it leaves money below zero. */
  confirmed?: boolean;
}

/** Annuls a movement. The key names one request, so a replay is told by what it reversed. */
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
    const { reversalOperationId } = await refusingBelowZero(tx, { now: deps.clock.wallNow(), confirmed: input.confirmed === true }, () =>
      reverseAuditedInTx(tx, deps, { ledger, actor, operationId, idempotencyKey, reason: WALLET_REASONS.annul }),
    );
    return { reversalOperationId, replayed: false };
  });
}
