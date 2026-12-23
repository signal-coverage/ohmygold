import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { IncomeExpenseScreen } from "./components/IncomeExpenseScreen";

// The ledger boundary renders this page only once the ledger has loaded, so Next cannot validate it as instant.
export const instant = false;

export const metadata: Metadata = { title: "Ingresos y gastos" };

/** The options are in the query string, which is only known in the browser or at request time. */
export default async function IncomeExpensePage() {
  await auth.protect();
  return (
    <Suspense fallback={<Skeleton label="Cargando el informe" lines={4} />}>
      <IncomeExpenseScreen />
    </Suspense>
  );
}
