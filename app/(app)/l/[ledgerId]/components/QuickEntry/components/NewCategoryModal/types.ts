import type { CategoryFormProps } from "@/components/CategoryForm";

export interface NewCategoryModalProps {
  /** The list the new category joins. */
  type: CategoryFormProps["type"];
  isOpen: boolean;
  onSaved: CategoryFormProps["onSaved"];
  onClose: () => void;
}
