import type { RouterOutputs } from "@/lib/trpc/client";

export type Rate = RouterOutputs["rate"]["list"][number];

/** What the form starts from. */
export interface RateStart {
  base?: string;
  quote?: string;
  /** The instant the rate is needed for. */
  at?: string;
  /** The rate to correct. */
  target?: Rate;
}
