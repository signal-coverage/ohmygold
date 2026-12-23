import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { CashFlowScreen } from "./components/CashFlowScreen";

export const metadata: Metadata = { title: "Cash flow" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default function CashFlowPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading the report" lines={4} />}>
      <CashFlowScreen />
    </Suspense>
  );
}
