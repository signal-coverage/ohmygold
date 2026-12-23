import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { NetWorthScreen } from "./components/NetWorthScreen";

export const metadata: Metadata = { title: "Net worth" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default function NetWorthPage() {
  return (
    <Suspense fallback={<Skeleton label="Loading the report" lines={4} />}>
      <NetWorthScreen />
    </Suspense>
  );
}
