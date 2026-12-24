import type { Account } from "@/lib/accounts/types";

export interface CategoryPickerProps {
  categories: readonly Account[];
  value: string | null;
  errorMessage?: string;
  onChange: (id: string) => void;
}
