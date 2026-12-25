import { z } from "zod";
import {
  CATEGORY_COLOURS,
  CATEGORY_ICONS,
  CATEGORY_NAME_MAX,
  categoryNameKey,
  normalizeCategoryName,
  type CategoryType,
} from "@/server/application/categories/consts";
import { CategoryNotFoundError, ValidationError } from "@/server/application/errors";
import type { CategoryRecord, LedgerTx } from "@/server/application/ports";
import { liveEntries } from "@/server/application/wallet/live-entries";
import type { PostedEntry } from "@/server/domain";

/** What a new category and an edited one both take. */
export const categoryFields = {
  name: z.string().transform(normalizeCategoryName).pipe(z.string().min(1, "no puede estar vacío").max(CATEGORY_NAME_MAX)),
  icon: z.enum(CATEGORY_ICONS),
  colour: z.enum(CATEGORY_COLOURS),
};

/**
 * A name is unique among the categories in use of one type; `ownId` is the category being renamed, which may keep its
 * own. The write lock on the ledger is what makes this hold: no index does.
 */
export async function requireFreeCategoryName(tx: LedgerTx, type: CategoryType, name: string, ownId?: string): Promise<void> {
  const key = categoryNameKey(name);
  const taken = (await tx.categories.all()).some((c) => c.id !== ownId && c.status === "ACTIVE" && c.type === type && categoryNameKey(c.name) === key);
  if (taken) throw new ValidationError(["name: ya existe una categoría con ese nombre"]);
}

/** The category, for a caller about to change it: a deleted one is as good as unknown. */
export async function requireCategoryInUse(tx: LedgerTx, categoryId: string): Promise<CategoryRecord> {
  const category = await tx.categories.get(categoryId);
  if (!category || category.status === "DELETED") throw new CategoryNotFoundError();
  return category;
}

/** categoryId -> live movements under it: annulled and replaced versions do not count. */
export function liveMovementsByCategory(entries: readonly PostedEntry[], labels: ReadonlyMap<string, string>): ReadonlyMap<string, number> {
  const movements = new Map<string, number>();
  for (const entry of liveEntries(entries)) {
    const categoryId = labels.get(entry.operationId);
    if (categoryId !== undefined) movements.set(categoryId, (movements.get(categoryId) ?? 0) + 1);
  }
  return movements;
}
