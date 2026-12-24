import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";

export interface CategoryFormProps {
  /** The list the new category joins. */
  type: CategoryType;
  onSaved: (categoryId: string) => void;
  onCancel: () => void;
}

export interface CategoryValues {
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
}
