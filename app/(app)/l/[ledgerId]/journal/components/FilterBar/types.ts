import type { Account } from "@/lib/accounts/types";
import type { JournalFilters } from "../JournalScreen/types";

export interface FilterBarProps {
  accounts: readonly Account[];
  filters: JournalFilters;
  onChange: (filters: JournalFilters) => void;
}
