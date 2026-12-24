import type { CategoryColourKey, CategoryIconKey, CategoryType } from "@/server/application/categories/consts";

export interface CategoryFormProps {
  /** The list the category is in; a new one joins it. */
  type: CategoryType;
  /** The category to change. Without one, the form creates a new one. */
  category?: { id: string; name: string; icon: CategoryIconKey; colour: CategoryColourKey };
  onSaved: (categoryId: string) => void;
  onCancel: () => void;
}

export interface CategoryValues {
  name: string;
  icon: CategoryIconKey;
  colour: CategoryColourKey;
}
