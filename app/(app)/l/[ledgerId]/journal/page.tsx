import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { JournalScreen } from "./components/JournalScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Movimientos" };

/** The screen reads the query string, which is only known in the browser or at request time. */
export default async function JournalPage() {
  await auth.protect();
  return (
    <Suspense fallback={<Skeleton label="Cargando los movimientos" lines={4} />}>
      <JournalScreen />
    </Suspense>
  );
}
