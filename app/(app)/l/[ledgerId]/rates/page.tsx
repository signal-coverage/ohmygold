import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { RatesScreen } from "./components/RatesScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Tipos de cambio" };

/** The screen reads the query string, which is only known in the browser or at request time. */
export default async function RatesPage() {
  await auth.protect();
  return (
    <Suspense fallback={<Skeleton label="Cargando tipos de cambio" lines={4} />}>
      <RatesScreen />
    </Suspense>
  );
}
