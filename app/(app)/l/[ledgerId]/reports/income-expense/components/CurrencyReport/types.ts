import type { RouterOutputs } from "@/lib/trpc/client";

/** One currency's block of the report. */
export type CurrencyReportProps = RouterOutputs["report"]["incomeExpense"]["currencies"][number];
