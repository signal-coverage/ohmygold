import { formSchema } from "@/lib/forms/checker";
import { CATEGORY_NAME_MAX } from "@/server/application/categories/consts";
import type { CategoryValues } from "./types";

/** The icon and colour are always one of the offered ones, so only the name can be wrong. */
export const categorySchema = formSchema<CategoryValues, CategoryValues>(({ name, icon, colour }, check) => ({
  name: check.text("name", name, "Ingrese un nombre.", CATEGORY_NAME_MAX),
  icon,
  colour,
}));
