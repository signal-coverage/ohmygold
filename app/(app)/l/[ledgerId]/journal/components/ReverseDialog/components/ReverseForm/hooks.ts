import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { nowLocal, wallClock } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { titleOf } from "../../../JournalScreen/utils";
import { earlierDates, isDateLocked, reversalSchema } from "../../utils";
import type { ReverseFormProps } from "./types";

export function useReverseForm({ item, onDone }: ReverseFormProps) {
  const { ledgerId, ledger, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  const [now] = useState(() => wallClock());
  const earliest = earlierDates(item, ledger, now);
  const reverse = trpc.operation.reverse.useMutation({ onSettled: useRefreshBooks() });
  const form = useForm({
    schema: reversalSchema(item, ledger),
    initial: { reason: "", isEarlier: false, at: earliest ?? nowLocal() },
    onSubmit: async (request, { idempotencyKey }) => {
      await reverse.mutateAsync({ ledgerId, operationId: item.operationId, idempotencyKey, ...request });
      toast.success(`Se anuló ${titleOf(item)}.`);
      onDone();
    },
  });
  return { form, canBeEarlier: earliest !== undefined, isLocked: isDateLocked(item, ledger), readOnlyReason };
}
