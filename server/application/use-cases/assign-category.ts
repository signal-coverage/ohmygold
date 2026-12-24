import { z } from "zod";
import { CategoryLockedError, LedgerNotFoundError, OperationNotFoundError, ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireCategory } from "@/server/application/use-cases/guards";
import { assertPostable, PeriodLockedError, type PostableInput } from "@/server/domain";

const schema = z.object({ operationId: z.uuid(), categoryId: z.uuid() });

export interface AssignCategoryInput {
  ledgerId: string;
  actor: Actor;
  operationId: string;
  categoryId: string;
}

/**
 * Moves a movement in effect to another category. The category is a label beside the operation, so nothing is annulled
 * or posted again; the change is only audited. A locked period and an archived ledger refuse it.
 */
export async function assignCategory(deps: UseCaseDeps, input: AssignCategoryInput): Promise<void> {
  const { operationId, categoryId } = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    const ledger = await tx.ledgers.get();
    if (!ledger) throw new LedgerNotFoundError(input.ledgerId);
    const operation = await tx.operations.get(operationId);
    if (!operation) throw new OperationNotFoundError(operationId);
    if (operation.type === "REVERSAL" || (await tx.operations.reversalOf(operationId)) !== null) {
      throw new ValidationError(["operationId: el movimiento ya no está vigente"]);
    }
    assertRelabelable({
      effectiveAt: operation.effectiveAt,
      ledgerStatus: ledger.status,
      ...(ledger.lockedThrough !== undefined && { lockedThrough: ledger.lockedThrough }),
      accounts: [],
      isReversalMirror: false,
    });
    await requireCategory(tx, categoryId, operation.type);

    const before = await tx.categories.labelOf(operationId);
    if (before === categoryId) return;
    await tx.categories.label(operationId, categoryId);
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "CATEGORY_CHANGED",
      entityType: "operation",
      entityId: operationId,
      before: { categoryId: before },
      after: { categoryId },
    });
  });
}

/** The rules of a new entry on the movement's date, told as they concern its category. */
function assertRelabelable(input: PostableInput): void {
  try {
    assertPostable(input);
  } catch (error) {
    throw error instanceof PeriodLockedError ? new CategoryLockedError() : error;
  }
}
