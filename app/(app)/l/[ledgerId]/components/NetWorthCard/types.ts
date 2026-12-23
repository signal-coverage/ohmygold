import type { RouterOutputs } from "@/lib/trpc/client";

export interface NetWorthCardProps {
  report: RouterOutputs["report"]["netWorth"];
}
