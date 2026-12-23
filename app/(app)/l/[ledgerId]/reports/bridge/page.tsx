import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { BridgeScreen } from "./components/BridgeScreen";

export const metadata: Metadata = { title: "Net worth bridge" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default function BridgePage() {
  return (
    <Suspense fallback={<Skeleton label="Loading the report" lines={4} />}>
      <BridgeScreen />
    </Suspense>
  );
}
