import type { RouterOutputs } from "@/lib/trpc/client";

/** One currency's block of the report. */
export type CurrencyCashFlowProps = RouterOutputs["report"]["cashFlow"]["currencies"][number];
