import type { CategoryType } from "@/server/application/categories/consts";
import type { OperationFieldsProps } from "../../types";

export interface CategoryFieldProps extends OperationFieldsProps {
  /** The list it is chosen from. */
  type: CategoryType;
}
