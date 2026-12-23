import type { Account } from "@/lib/accounts/types";
import type { OperationFieldsProps } from "../../types";

export interface AccountPickerProps extends OperationFieldsProps {
  field: "accountId" | "toAccountId" | "categoryId" | "feeCategoryId";
  label: string;
  offered: readonly Account[];
}
