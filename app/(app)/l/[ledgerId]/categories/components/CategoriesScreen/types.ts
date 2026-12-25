import type { RouterOutputs } from "@/lib/trpc/client";
import type { CategoryType } from "@/server/application/categories/consts";

export type Category = RouterOutputs["category"]["list"][number];

/** What the form opens on: a new category of a type, or one to change. */
export interface CategoryFormStart {
  type: CategoryType;
  category?: Category;
}
