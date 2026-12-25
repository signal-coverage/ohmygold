import type { RouterOutputs } from "@/lib/trpc/client";

export type UnvaluedLine = RouterOutputs["report"]["incomeExpense"]["unvalued"][number];

export interface IncompleteBannerProps {
  unvalued: readonly UnvaluedLine[];
  /** The currencies the report values in. */
  into: readonly string[];
  /** Names, by id, of the lines that are not accounts, such as a category's. */
  names?: ReadonlyMap<string, string>;
}
