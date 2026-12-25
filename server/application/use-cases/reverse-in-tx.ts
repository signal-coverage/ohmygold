import { OperationNotFoundError, OutOfOrderLotActivityError, StoreInvariantError } from "@/server/application/errors";
import type { LedgerRecord, LedgerTx } from "@/server/application/ports";
import { lotKey } from "@/server/application/context";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { provenanceFields, type Provenance } from "@/server/application/use-cases/post-in-tx";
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
 * restored or voided, under the original's category. It does not look at idempotency and does not write the audit row,
 * so a correction can reverse and post a replacement in one transaction with one audit row.
 */
export async function reverseInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: { ledger: LedgerRecord; operationId: string; idempotencyKey: string; reason: string; requestedEffectiveAt?: Date; original?: Provenance },
): Promise<ReversedOperation> {
  const { ledger, operationId } = input;
  const { ids } = deps;

  const original = await tx.operations.get(operationId);
  if (!original) throw new OperationNotFoundError(operationId);
  const entry = await tx.entries.forOperation(operationId);
  if (!entry) throw new StoreInvariantError(`operation ${operationId} has no entry`);

  const consumed = await tx.lots.consumptionsFor(entry.id);
  const plan = planReversal({
    original: entry,
    originalIsReversal: original.type === "REVERSAL" || entry.kind === "REVERSAL",
    alreadyReversed: (await tx.operations.reversalOf(operationId)) !== null,
    consumptionsByOriginal: consumed,
    lotsCreatedByOriginal: await tx.lots.createdBy(entry.id),
    lots: await tx.lots.all(),
    now: deps.clock.wallNow(),
    ledgerStatus: ledger.status,
    ...(input.requestedEffectiveAt !== undefined && { requestedEffectiveAt: input.requestedEffectiveAt }),
    ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
    accounts: new Map((await tx.accounts.all()).map((a) => [a.id, a])),
  });

  // Restoring or voiding lots changes what later FIFO draws should have found: refuse it behind later lot activity.
  const touchedLots = new Set([...consumed.map((c) => c.lotId), ...plan.lotsVoided]);
  const pairs = new Map(plan.lotsAfter.filter((l) => touchedLots.has(l.id)).map((l) => [lotKey(l.accountId, l.currency), l] as const));
  for (const lot of pairs.values()) {
    const latest = await tx.lots.lastActivity(lot.accountId, lot.currency);
    if (latest && plan.effectiveAt.getTime() < latest.getTime()) throw new OutOfOrderLotActivityError(lot.accountId, lot.currency, latest);
  }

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
    ...provenanceFields(input.original),
  });
  // The reversal takes the original's category, so a report can place any entry by its own operation.
  const categoryId = await tx.categories.labelOf(operationId);
  if (categoryId !== null) await tx.categories.label(reversalOperationId, categoryId);

  const postings: PostedPosting[] = plan.mirror.map((p) => ({ ...p, id: ids.newId() }));
  const entryId = ids.newId();
  await tx.entries.insert({ id: entryId, operationId: reversalOperationId, seq, effectiveAt: plan.effectiveAt, kind: "REVERSAL", reversesEntryId: entry.id, postings });

  // Only the lots the original touched change: consumed ones get their quantity back, created ones are voided.
  const changed = plan.lotsAfter.filter((lot) => touchedLots.has(lot.id));
  if (changed.length > 0) await tx.lots.apply(changed);

  return { reversalOperationId, entryId, seq };
}
