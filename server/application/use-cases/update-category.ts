import { z } from "zod";
import type { CategoryColourKey, CategoryIconKey } from "@/server/application/categories/consts";
import type { Actor } from "@/server/application/ports";
import { categoryFields, requireCategoryInUse, requireFreeCategoryName } from "@/server/application/use-cases/categories-shared";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";

const schema = z.object({ categoryId: z.uuid(), ...categoryFields });

export interface UpdateCategoryInput {
  ledgerId: string;
  actor: Actor;
  categoryId: string;
  /** Unique within the list of the category's type, as on creation. */
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
}

/** Renames a category or changes how it looks. Its type never changes: the movements under it keep theirs. */
export async function updateCategory(deps: UseCaseDeps, input: UpdateCategoryInput): Promise<void> {
  const { categoryId, ...changes } = parseInput(schema, input);

  await deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    const { type, name, icon, colour } = await requireCategoryInUse(tx, categoryId);
    await requireFreeCategoryName(tx, type, changes.name, categoryId);

    await tx.categories.update(categoryId, changes);
    await tx.audit.append({
      actorId: input.actor.userId,
      action: "CATEGORY_UPDATED",
      entityType: "category",
      entityId: categoryId,
      before: { name, icon, colour },
      after: changes,
    });
  });
}
