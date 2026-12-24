import { z } from "zod";
import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";
import type { Actor } from "@/server/application/ports";
import { parseInput, type UseCaseDeps } from "@/server/application/use-cases/deps";
import { liveEntries } from "@/server/application/wallet/live-entries";

const schema = z.object({ ledgerId: z.uuid(), actor: z.object({ userId: z.string().min(1) }) });

export interface CategoryListItem {
  id: string;
  type: CategoryType;
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
  /** Live movements under this category: annulled and replaced versions do not count. */
  movements: number;
}

/** The categories in use, every type together, ordered by name then id. Deleted ones are left out. */
export async function listCategories(deps: UseCaseDeps, input: { ledgerId: string; actor: Actor }): Promise<CategoryListItem[]> {
  const { ledgerId, actor } = parseInput(schema, input);
  return deps.uow.run(
    { ledgerId, actor, mode: "read" },
    async (tx) => {
      const [categories, labels, entries] = await Promise.all([tx.categories.all(), tx.categories.labels(), tx.entries.all()]);
      const movements = new Map<string, number>();
      for (const entry of liveEntries(entries)) {
        const categoryId = labels.get(entry.operationId);
        if (categoryId !== undefined) movements.set(categoryId, (movements.get(categoryId) ?? 0) + 1);
      }
      return categories
        .filter((c) => c.status === "ACTIVE")
        .sort((a, b) => a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id))
        .map(({ id, type, name, icon, colour }) => ({ id, type, name, icon, colour, movements: movements.get(id) ?? 0 }));
    },
    { isolation: "REPEATABLE_READ_READ_ONLY" },
  );
}
