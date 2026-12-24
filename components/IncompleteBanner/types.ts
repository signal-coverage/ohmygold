import type { RouterOutputs } from "@/lib/trpc/client";

export type UnvaluedLine = RouterOutputs["report"]["netWorth"]["unvalued"][number];

export interface IncompleteBannerProps {
  unvalued: readonly UnvaluedLine[];
  /**
   * The currencies the report values in. The bridge has two, and its lines do not say which of them lacked the rate, so
   * both are offered.
   */
  into: readonly string[];
  /** Names, by id, of the lines that are not accounts, such as a category's. */
  names?: ReadonlyMap<string, string>;
}
