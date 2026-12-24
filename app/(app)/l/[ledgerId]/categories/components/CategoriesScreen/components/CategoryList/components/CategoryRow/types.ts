import type { CategoryListProps } from "../../types";

export interface CategoryRowProps extends Pick<CategoryListProps, "readOnlyReason" | "onEdit" | "onRemove"> {
  category: CategoryListProps["categories"][number];
}
