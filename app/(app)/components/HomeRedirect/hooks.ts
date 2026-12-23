import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { trpc } from "@/lib/trpc/client";
import { entryPath } from "./utils";

export function useOpenFirstLedger() {
  const router = useRouter();
  const ledgers = trpc.ledger.list.useQuery();
  const target = ledgers.data && entryPath(ledgers.data);
  useEffect(() => {
    if (target !== undefined) router.replace(target);
  }, [router, target]);
  return ledgers;
}
