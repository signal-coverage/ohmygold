import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { IncomeExpenseScreen } from "./components/IncomeExpenseScreen";

export const metadata: Metadata = { title: "Income and expense" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default function IncomeExpensePage() {
  return (
    <Suspense fallback={<Skeleton label="Loading the report" lines={4} />}>
      <IncomeExpenseScreen />
    </Suspense>
  );
}
