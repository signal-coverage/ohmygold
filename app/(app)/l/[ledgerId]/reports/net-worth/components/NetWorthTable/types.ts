import type { RouterOutputs } from "@/lib/trpc/client";

export type NetWorthReport = RouterOutputs["report"]["netWorth"];

export interface NetWorthTableProps {
  report: NetWorthReport;
}
