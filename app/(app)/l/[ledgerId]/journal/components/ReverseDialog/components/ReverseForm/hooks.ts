import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { nowLocal, wallClock } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { titleOf } from "../../../JournalScreen/utils";
import { firstChoosableDate, isDateLocked, reversalSchema } from "../../utils";
import type { ReverseFormProps } from "./types";

export function useReverseForm({ item, onDone }: ReverseFormProps) {
  const { ledgerId, ledger, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  const [now] = useState(() => wallClock());
  const firstDate = firstChoosableDate(item, ledger, now);
  const reverse = trpc.operation.reverse.useMutation({ onSettled: useRefreshBooks() });
  const form = useForm({
    schema: reversalSchema(item, ledger),
    initial: { reason: "", isDateChosen: false, at: firstDate ?? nowLocal() },
    canConfirmBelowZero: true,
    onSubmit: async (request, { idempotencyKey, confirmed }) => {
      await reverse.mutateAsync({ ledgerId, operationId: item.operationId, idempotencyKey, confirmed, ...request });
      toast.success(`Se anuló ${titleOf(item)}.`);
      onDone();
    },
  });
  return { form, canChooseDate: firstDate !== undefined, isLocked: isDateLocked(item, ledger), readOnlyReason };
}
