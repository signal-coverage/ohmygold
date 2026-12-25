import { useLayoutEffect, useState } from "react";
import type { OperationCommand, OperationExtra, OperationType } from "@/components/OperationForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc, type RouterOutputs } from "@/lib/trpc/client";

export function useNewOperation() {
  const { ledgerId } = useCurrentLedger();
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const categories = trpc.category.list.useQuery({ ledgerId });
  const refreshBooks = useRefreshBooks();
  // Settled, not only succeeded: when the reply is lost the operation may exist all the same.
  const post = trpc.operation.post.useMutation({ onSettled: refreshBooks });
  const [type, setType] = useState<OperationType>("EXPENSE");
  const [recorded, setRecorded] = useState<RouterOutputs["operation"]["post"]>();
  // The router keeps the page mounted: old news would still be here on the way back.
  useLayoutEffect(() => () => setRecorded(undefined), []);

  async function record(command: OperationCommand, { categoryId, confirmed }: OperationExtra) {
    setRecorded(undefined);
    setRecorded(await post.mutateAsync({ ledgerId, command, confirmed, ...(categoryId !== undefined && { categoryId }) }));
  }

  function changeType(next: OperationType) {
    setType(next);
    setRecorded(undefined);
  }

  return { accounts, categories, type, changeType, record, recorded, accountsPath: ledgerPath(ledgerId, "/accounts"), journalPath: ledgerPath(ledgerId, "/journal") };
}
