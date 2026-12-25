import { refusingBelowZero } from "@/server/application/below-zero";
import { commandPayload, parsePostCommand, requireUuidAccountIds, type PostCommand } from "@/server/application/commands";
import type { DuplicateWarning } from "@/server/application/context";
import { LedgerNotFoundError } from "@/server/application/errors";
import type { Actor, LedgerRecord, LedgerTx } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { findReplay, postInTx, resultOfReplay, type PostedOperation } from "@/server/application/use-cases/post-in-tx";

export interface PostOperationResult {
  operationId: string;
  entryId: string;
  seq: number;
  /** True when the idempotency key had already produced this operation; nothing was written. */
  replayed: boolean;
  /** R11: possible duplicates. Never blocks the post. */
  warnings: DuplicateWarning[];
}

/**
 * Posts one operation (any of the six types) to a ledger, atomically. `command` is untrusted input.
 * The unit of work enforces membership and role and holds the ledger lock for the whole run.
 * Unless `confirmed`, it is refused when it would leave money below zero (see `refusingBelowZero`).
 */
export async function postOperation(
  deps: UseCaseDeps,
  input: { ledgerId: string; actor: Actor; command: unknown; categoryId?: string; confirmed?: boolean },
): Promise<PostOperationResult> {
  const command = parsePostCommand(input.command);
  requireUuidAccountIds(command);
  const payload = commandPayload(command);
  const { categoryId } = input;

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    const prior = await findReplay(tx, command.idempotencyKey, payload, categoryId);
    if (prior) return { ...(await resultOfReplay(tx, prior)), replayed: true };

    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(input.ledgerId);

    const posted = await refusingBelowZero(tx, { now: deps.clock.wallNow(), confirmed: input.confirmed === true }, () =>
      postAuditedInTx(tx, deps, { ledger, actor: input.actor, command, ...(categoryId !== undefined && { categoryId }) }),
    );
    return { ...posted, replayed: false };
  });
}

/** Posts a new operation with its audit row, for a caller that owns the write unit of work and has ruled out a replay. */
export async function postAuditedInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledger: LedgerRecord; actor: Actor; command: PostCommand; categoryId?: string },
): Promise<PostedOperation> {
  const { ledger, actor, command, categoryId } = input;
  const posted = await postInTx(tx, deps, { ledger, command, ...(categoryId !== undefined && { categoryId }) });
  await tx.audit.append({
    actorId: actor.userId,
    action: "OPERATION_POSTED",
    entityType: "operation",
    entityId: posted.operationId,
    after: { entryId: posted.entryId, seq: posted.seq, payload: commandPayload(command) },
  });
  return posted;
}
