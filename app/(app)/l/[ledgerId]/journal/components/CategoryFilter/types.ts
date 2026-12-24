import type { RouterOutputs } from "@/lib/trpc/client";

export interface CategoryFilterProps {
  /** Undefined while the categories load, or when the address names none of them. */
  category: RouterOutputs["category"]["list"][number] | undefined;
  onClear: () => void;
}
