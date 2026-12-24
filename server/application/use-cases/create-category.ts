import { z } from "zod";
import {
  CATEGORY_COLOURS,
  CATEGORY_ICONS,
  CATEGORY_NAME_MAX,
  CATEGORY_TYPES,
  categoryNameKey,
  normalizeCategoryName,
  type CategoryColourKey,
  type CategoryIconKey,
  type CategoryType,
} from "@/server/application/categories/consts";
import { ValidationError } from "@/server/application/errors";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { requireActiveLedger } from "@/server/application/use-cases/guards";

const schema = z.object({
  type: z.enum(CATEGORY_TYPES),
  name: z.string().transform(normalizeCategoryName).pipe(z.string().min(1, "no puede estar vacío").max(CATEGORY_NAME_MAX)),
  icon: z.enum(CATEGORY_ICONS),
  colour: z.enum(CATEGORY_COLOURS),
});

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

  // The write lock on the ledger is what keeps names unique: no index does.
  return deps.uow.run({ ledgerId: input.ledgerId, actor: input.actor, mode: "write" }, async (tx) => {
    await requireActiveLedger(tx, input.ledgerId);

    const key = categoryNameKey(params.name);
    const taken = (await tx.categories.all()).some((c) => c.status === "ACTIVE" && c.type === params.type && categoryNameKey(c.name) === key);
    if (taken) throw new ValidationError(["name: ya existe una categoría con ese nombre"]);

    const id = deps.ids.newId();
    await tx.categories.create({ id, ...params });
    await tx.audit.append({ actorId: input.actor.userId, action: "CATEGORY_CREATED", entityType: "category", entityId: id, after: params });
    return { id };
  });
}
