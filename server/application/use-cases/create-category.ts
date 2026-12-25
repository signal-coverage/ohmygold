import { z } from "zod";
import { CATEGORY_TYPES, type CategoryColourKey, type CategoryIconKey, type CategoryType } from "@/server/application/categories/consts";
import type { Actor } from "@/server/application/ports";
import { categoryFields, requireFreeCategoryName } from "@/server/application/use-cases/categories-shared";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";

const schema = z.object({ type: z.enum(CATEGORY_TYPES), ...categoryFields });

export interface CreateCategoryInput {
  ledgerId: string;
  actor: Actor;
  type: CategoryType;
  /** Unique within the list of its type, ignoring case and extra spaces. */
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
}

export async function createCategory(deps: UseCaseDeps, input: CreateCategoryInput): Promise<{ id: string }> {
  const params = parseInput(schema, input);

  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);
    await requireFreeCategoryName(tx, params.type, params.name);

    const id = deps.ids.newId();
    await tx.categories.create({ id, ...params });
    await tx.audit.append({ actorId: input.actor.userId, action: "CATEGORY_CREATED", entityType: "category", entityId: id, after: params });
    return { id };
  });
}
