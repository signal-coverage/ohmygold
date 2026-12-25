import { toJson } from "@/server/application/audit";
import { isCategoryType } from "@/server/application/categories/consts";
import type { PostCommand } from "@/server/application/commands";
import { commandPayload } from "@/server/application/commands";
import {
  assertLotChronology,
  currencyCodesOf,
  duplicateWarnings,
  ensureFxClearing,
  fxClearingCodes,
  loadPostingContext,
  lotKey,
  touchedLotKeys,
  type DuplicateWarning,
} from "@/server/application/context";
import { IdempotencyConflictError, StoreInvariantError, ValidationError } from "@/server/application/errors";
import { planOperation } from "@/server/application/plan-operation";
import type { Ids, LedgerRecord, LedgerTx, OperationRecord } from "@/server/application/ports";
import type { UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireCategory } from "@/server/application/use-cases/guards";
import { RULE_VERSION, assertPostable, canonicalJson, type PostedPosting } from "@/server/domain";

/** Who first recorded an operation and when, for one that repeats an earlier record (a correction, an import). */
export interface Provenance {
  recordedAt?: Date;
  createdBy?: string;
}

/** The columns an operation keeps its provenance in. */
export const provenanceFields = (original: Provenance | undefined) => ({
  ...(original?.recordedAt !== undefined && { originalRecordedAt: original.recordedAt }),
  ...(original?.createdBy !== undefined && { originalCreatedBy: original.createdBy }),
});

export interface PostedOperation {
  operationId: string;
  entryId: string;
  seq: number;
  /** Always empty on a replay. */
  warnings: DuplicateWarning[];
}

/** `posting#3` -> 3. The planners reference postings by position because ids do not exist yet. */
export function postingIndexOf(ref: string): number {
  const match = /^posting#(\d+)$/.exec(ref);
  if (!match) throw new StoreInvariantError(`unexpected posting reference "${ref}"`);
  return Number(match[1]);
}

/**
 * R15: the operation already stored under `key`, if any. The same payload is the same request (returns it); another
 * payload is a conflict. Runs under the ledger lock, so two identical concurrent commands cannot both miss it.
 * The category is not in the payload (it can be changed afterwards), so one stated here is checked against the label.
 */
export async function findReplay(tx: LedgerTx, key: string, payload: unknown, categoryId?: string): Promise<OperationRecord | null> {
  const prior = await tx.operations.byIdempotencyKey(key);
  if (!prior) return null;
  if (canonicalJson(toJson(prior.payload)) !== canonicalJson(toJson(payload))) throw new IdempotencyConflictError(key);
  if (categoryId !== undefined && (await tx.categories.labelOf(prior.id)) !== categoryId) throw new IdempotencyConflictError(key);
  return prior;
}

export async function resultOfReplay(tx: LedgerTx, prior: OperationRecord): Promise<PostedOperation> {
  const entry = await tx.entries.forOperation(prior.id);
  if (!entry) throw new StoreInvariantError(`operation ${prior.id} has no entry`);
  return { operationId: prior.id, entryId: entry.id, seq: entry.seq, warnings: [] };
}

/**
 * Plans, checks and stores one operation inside the caller's write unit of work. It does not look at idempotency
 * and does not write the audit row: the use case that owns the unit of work does both, so a correction can post
 * its replacement in the same transaction as the reversal and leave a single audit row.
 */
export async function postInTx(
  tx: LedgerTx,
  deps: UseCaseDeps,
  input: {
    ledger: LedgerRecord;
    command: PostCommand;
    /** The movement's category, required of every type that takes one. It is stored beside the operation, never in its payload. */
    categoryId?: string;
    /**
     * Instead of `categoryId`, the one a correction carries over from the operation it replaces. Nobody is choosing it, so
     * it is not checked: one deleted since is no reason to refuse.
     */
    keptCategoryId?: string;
    /** Set when the operation replaces another one (a correction). */
    supersedes?: { operationId: string };
    original?: Provenance;
    /** Where the ids of new lots come from, `deps.ids` by default. FIFO breaks ties by lot id, so an import chooses them. */
    lotIds?: Ids;
  },
): Promise<PostedOperation> {
  const { ledger, command, categoryId } = input;
  const label = categoryId ?? input.keptCategoryId;
  const { ids } = deps;
  const postable = (accounts: Array<{ id: string; status: "OPEN" | "CLOSED"; openedAt: string }>) =>
    assertPostable({
      effectiveAt: command.effectiveAt,
      ledgerStatus: ledger.status,
      ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
      accounts,
      isReversalMirror: false,
    });

  // Ledger-wide guards first, so an archived ledger or a locked period is reported before anything else.
  postable([]);
  if (categoryId !== undefined) await requireCategory(tx, categoryId, command.type);
  else if (label === undefined && isCategoryType(command.type)) throw new ValidationError(["categoryId: elija una categoría"]);

  await ensureFxClearing(tx, fxClearingCodes(command, ledger.functional.code), ids);
  const { ctx, accounts } = await loadPostingContext(tx, { ledger, effectiveAt: command.effectiveAt, currencyCodes: currencyCodesOf(command), ids: input.lotIds ?? ids });
  const planned = planOperation(ctx, command, ctx.currencies);

  const touched = [...new Set(planned.postings.map((p) => p.accountId))].map((id) => {
    const account = accounts.get(id);
    if (!account) throw new StoreInvariantError(`the plan touches unknown account ${id}`);
    return { id: account.id, status: account.status, openedAt: account.openedAt };
  });
  const { effectiveDate } = postable(touched);

  // A correction posts over the reversal it has just written: that reversal is not later activity for its replacement.
  const superseded = input.supersedes ? await tx.entries.forOperation(input.supersedes.operationId) : null;
  const activity = new Map<string, Date>();
  for (const { accountId, currency } of touchedLotKeys(planned, ctx)) {
    const latest = await tx.lots.lastActivity(accountId, currency, superseded ? { ignoreReversalOf: superseded.id } : undefined);
    if (latest) activity.set(lotKey(accountId, currency), latest);
  }
  assertLotChronology(planned, ctx, activity);

  // Possible duplicates are looked up before the new operation exists, so it cannot match itself.
  const duplicates = new Map<string, OperationRecord>();
  for (const posting of planned.postings) {
    for (const found of await tx.operations.findDuplicates({ accountId: posting.accountId, effectiveDate, amount: posting.amount, description: command.description })) {
      // The same figures under another category are another movement, not this one entered twice.
      if ((await tx.categories.labelOf(found.id)) === (label ?? null)) duplicates.set(found.id, found);
    }
  }

  const seq = await tx.ledgers.bumpSeq();
  const operationId = ids.newId();
  await tx.operations.insert({
    id: operationId,
    type: command.type,
    effectiveAt: command.effectiveAt,
    effectiveDate,
    description: command.description,
    payload: commandPayload(command),
    ruleVersion: RULE_VERSION,
    idempotencyKey: command.idempotencyKey,
    ...(command.externalRef !== undefined && { externalRef: command.externalRef }),
    ...(command.evidenceRef !== undefined && { evidenceRef: command.evidenceRef }),
    ...(input.supersedes !== undefined && { supersedesOperationId: input.supersedes.operationId }),
    ...provenanceFields(input.original),
  });
  if (label !== undefined) await tx.categories.label(operationId, label);

  const postings: PostedPosting[] = planned.postings.map((p) => ({ ...p, id: ids.newId() }));
  const entryId = ids.newId();
  await tx.entries.insert({ id: entryId, operationId, seq, effectiveAt: command.effectiveAt, kind: "POSTING", postings });

  const postingId = (ref: string): string => {
    const posting = postings[postingIndexOf(ref)];
    if (!posting) throw new StoreInvariantError(`posting reference "${ref}" points outside the entry`);
    return posting.id;
  };
  const after = new Map(planned.lotsAfter.map((l) => [l.id, l]));
  for (const created of planned.lotsCreated) await tx.lots.insert(after.get(created.id) ?? created, postingId(created.sourcePostingRef));
  const consumed = new Set(planned.consumptions.map((c) => c.lotId));
  const changed = planned.lotsAfter.filter((l) => consumed.has(l.id) && !planned.lotsCreated.some((c) => c.id === l.id));
  if (changed.length > 0) await tx.lots.apply(changed);
  for (const c of planned.consumptions) {
    await tx.lots.addConsumption({ lotId: c.lotId, postingId: postingId(c.postingRef), qty: c.qty, costFunctional: c.costFunctional });
  }

  return { operationId, entryId, seq, warnings: duplicateWarnings([...duplicates.values()]) };
}
