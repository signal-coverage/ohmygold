import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import { entryPath } from "./utils";

/** Opens the first ledger, preparing a wallet before that for someone who has none. */
export function useOpenFirstLedger() {
  const router = useRouter();
  const utils = trpc.useUtils();
  const ledgers = trpc.ledger.list.useQuery();
  const starter = trpc.wallet.createStarter.useMutation({ onSuccess: () => void utils.ledger.list.invalidate() });

  const isNewcomer = ledgers.data?.length === 0;
  // Effects can run again (Strict Mode, a route shown again): ask only once. A failure is retried by hand.
  const hasAsked = useRef(false);
  const { mutate } = starter;
  useEffect(() => {
    if (!isNewcomer || hasAsked.current) return;
    hasAsked.current = true;
    mutate();
  }, [isNewcomer, mutate]);

  // The new wallet's id stands in until the list that holds it has loaded; both give the same path.
  const target = (ledgers.data && entryPath(ledgers.data)) ?? (starter.data && ledgerPath(starter.data.ledgerId));
  useEffect(() => {
    if (target !== undefined) router.replace(target);
  }, [router, target]);

  return { ledgers, starter };
}
