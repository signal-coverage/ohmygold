import { Suspense } from "react";
import { LedgerBoundary } from "@/components/LedgerBoundary";
import { Skeleton } from "@/components/ui/Skeleton";

/** The ledger id is URL data, so it is read under a boundary: navigating between ledgers stays instant. */
export default function LedgerLayout({ children, params }: LayoutProps<"/l/[ledgerId]">) {
  return (
    <Suspense fallback={<Skeleton label="Cargando el libro" lines={4} />}>
      {params.then(({ ledgerId }) => (
        <LedgerBoundary ledgerId={ledgerId}>{children}</LedgerBoundary>
      ))}
    </Suspense>
  );
}
