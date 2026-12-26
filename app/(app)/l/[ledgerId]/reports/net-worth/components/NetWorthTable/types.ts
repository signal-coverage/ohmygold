import type { RouterOutputs } from "@/lib/trpc/client";

/** One currency's block of the report. */
export type NetWorthTableProps = RouterOutputs["report"]["netWorth"]["currencies"][number];
