import { z } from "zod";
import { CategoryInUseError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { liveMovementsByCategory, requireCategoryInUse } from "@/server/application/use-cases/categories-shared";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";

const schema = z.object({ categoryId: z.uuid() });

export interface DeleteCategoryInput {
  ledgerId: string;
  actor: Actor;
  categoryId: string;
}

/**
 * Takes a category out of use, once no live movement is under it. The record stays, so annulled versions can still name
 * it, and its name is free again.
 */
export async function deleteCategory(deps: UseCaseDeps, input: DeleteCategoryInput): Promise<void> {
  const { categoryId } = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const { type, name, icon, colour, status } = await requireCategoryInUse(tx, categoryId);
    const movements = liveMovementsByCategory(await tx.entries.all(), await tx.categories.labels()).get(categoryId) ?? 0;
    if (movements > 0) throw new CategoryInUseError(name, movements);

    await tx.categories.update(categoryId, { status: "DELETED" });
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "CATEGORY_DELETED",
      entityType: "category",
      entityId: categoryId,
      before: { type, name, icon, colour, status },
      after: { status: "DELETED" },
    });
  });
}
