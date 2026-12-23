import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RatesScreen } from "./components/RatesScreen";

export const metadata: Metadata = { title: "Exchange rates" };

/** The screen reads the query string, which is only known in the browser or at request time. */
export default function RatesPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading rates" lines={4} />}>
      <RatesScreen />
    </Suspense>
  );
}
