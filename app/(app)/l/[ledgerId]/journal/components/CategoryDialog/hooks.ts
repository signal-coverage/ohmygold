import { useToast } from "@/components/ui/Toast";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { JournalItem } from "../JournalScreen/types";
import { titleOf } from "../JournalScreen/utils";

/** Gives a movement another category. The category is a label: nothing is annulled or recorded anew. */
export function useAssignCategory(item: JournalItem, onDone: () => void) {
  const { ledgerId } = useCurrentLedger();
  const toast = useToast();
  const assign = trpc.category.assign.useMutation({ onSettled: useRefreshBooks() });
  return async function assignCategory(categoryId: string) {
    await assign.mutateAsync({ ledgerId, operationId: item.operationId, categoryId });
    toast.success(`Se cambió la categoría del movimiento «${titleOf(item)}».`);
    onDone();
  };
}
