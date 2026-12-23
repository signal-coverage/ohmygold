import type { LocalDateTime } from "@/lib/format";
import type { RouterInputs } from "@/lib/trpc/client";
import type { Rate, RateStart } from "../RatesScreen/types";

export interface RateFormProps {
  rates: readonly Rate[];
  start: RateStart;
  /** Added, or given up. */
  onDone: () => void;
}

export interface RateValues {
  base: string | null;
  quote: string | null;
  rate: string;
  at: LocalDateTime;
  source: string;
  isCorrection: boolean;
  supersedesId: string | null;
}

export type NewRate = Omit<RouterInputs["rate"]["add"], "ledgerId" | "rateId">;

export interface RateBook {
  /** The rates not superseded, the only ones that can be corrected. */
  inForce: readonly Rate[];
  currencies: readonly { code: string }[];
  timezone: string;
}
