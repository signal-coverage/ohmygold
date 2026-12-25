import { randomUUID } from "node:crypto";
import { isCategoryType, type CategoryType } from "@/server/application/categories/consts";
import type { Actor, UnitOfWork } from "@/server/application/ports";

/**
 * For a test that posts a command and does not care under which category: one per type, made when first needed through
 * the store itself, so it adds no audit row. Gives the `categoryId` part of the post, nothing for a type that takes none.
 */
export function defaultCategories(unitOfWork: UnitOfWork, ledgerId: string, actor: Actor) {
  const made = new Map<CategoryType, Promise<string>>();

  const make = async (type: CategoryType): Promise<string> => {
    const id = randomUUID();
    await unitOfWork.run({ ledgerId, actor, mode: "write" }, (tx) => tx.categories.create({ id, type, name: `Any ${type}`, icon: "other", colour: "neutral" }));
    return id;
  };

  return async (command: unknown): Promise<{ categoryId?: string }> => {
    const { type } = command as { type?: string };
    if (type === undefined || !isCategoryType(type)) return {};
    // The promise is kept, so that posts made at once share one category.
    const id = made.get(type) ?? make(type);
    made.set(type, id);
    return { categoryId: await id };
  };
}
