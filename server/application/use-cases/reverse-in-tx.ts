import { OperationNotFoundError, StoreInvariantError } from "@/server/application/errors";
import type { LedgerRecord, LedgerTx } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { RULE_VERSION, planReversal, type PostedPosting } from "@/server/domain";

/** The request a reversal operation stores as its payload; two reversals with one key are the same request iff these match. */
export function reversalPayload(input: { reversesOperationId: string; reason: string; requestedEffectiveAt?: Date }): Record<string, unknown> {
  return {
    type: "REVERSAL",
    reversesOperationId: input.reversesOperationId,
    reason: input.reason,
    effectiveAt: input.requestedEffectiveAt?.toISOString() ?? null,
  };
}

export interface ReversedOperation {
  reversalOperationId: string;
  entryId: string;
  seq: number;
}

/**
 * Stores the mirror of `operationId` inside the caller's write unit of work: a REVERSAL operation and entry, lots
 * restored or voided. It does not look at idempotency and does not write the audit row, so a correction can reverse and
 * post a replacement in one transaction with one audit row.
 */
export async function reverseInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledger: LedgerRecord; operationId: string; idempotencyKey: string; reason: string; requestedEffectiveAt?: Date },
): Promise<ReversedOperation> {
  const { ledger, operationId } = input;
  const { ids } = deps;

  const original = await tx.operations.get(operationId);
  if (!original) throw new OperationNotFoundError(operationId);
  const entry = await tx.entries.forOperation(operationId);
  if (!entry) throw new StoreInvariantError(`operation ${operationId} has no entry`);

  const plan = planReversal({
    original: entry,
    originalIsReversal: original.type === "REVERSAL" || entry.kind === "REVERSAL",
    alreadyReversed: (await tx.operations.reversalOf(operationId)) !== null,
    consumptionsByOriginal: await tx.lots.consumptionsFor(entry.id),
    lotsCreatedByOriginal: await tx.lots.createdBy(entry.id),
    lots: await tx.lots.all(),
    now: deps.clock.now(),
    timezone: ledger.timezone,
    ledgerStatus: ledger.status,
    ...(input.requestedEffectiveAt !== undefined && { requestedEffectiveAt: input.requestedEffectiveAt }),
    ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
    accounts: new Map((await tx.accounts.all()).map((a) => [a.id, a])),
  });

  const seq = await tx.ledgers.bumpSeq();
  const reversalOperationId = ids.newId();
  await tx.operations.insert({
    id: reversalOperationId,
    type: "REVERSAL",
    effectiveAt: plan.effectiveAt,
    effectiveDate: plan.effectiveDate,
    description: input.reason,
    payload: reversalPayload({ reversesOperationId: operationId, reason: input.reason, ...(input.requestedEffectiveAt !== undefined && { requestedEffectiveAt: input.requestedEffectiveAt }) }),
    ruleVersion: RULE_VERSION,
    idempotencyKey: input.idempotencyKey,
    reversesOperationId: operationId,
  });

  const postings: PostedPosting[] = plan.mirror.map((p) => ({ ...p, id: ids.newId() }));
  const entryId = ids.newId();
  await tx.entries.insert({ id: entryId, operationId: reversalOperationId, seq, effectiveAt: plan.effectiveAt, kind: "REVERSAL", reversesEntryId: entry.id, postings });

  // Only the lots the original touched change: consumed ones get their quantity back, created ones are voided.
  const touched = new Set([...(await tx.lots.consumptionsFor(entry.id)).map((c) => c.lotId), ...plan.lotsVoided]);
  const changed = plan.lotsAfter.filter((lot) => touched.has(lot.id));
  if (changed.length > 0) await tx.lots.apply(changed);

  return { reversalOperationId, entryId, seq };
}
