import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatementScreen } from "./components/StatementScreen";

export const metadata: Metadata = { title: "Statement" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default function StatementPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading the report" lines={4} />}>
      <StatementScreen />
    </Suspense>
  );
}
