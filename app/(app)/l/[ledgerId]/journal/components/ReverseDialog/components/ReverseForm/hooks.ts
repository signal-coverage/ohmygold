import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { nowIn } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { earlierDates, reversalSchema } from "../../utils";
import type { ReverseFormProps } from "./types";

export function useReverseForm({ item, onDone }: ReverseFormProps) {
  const { ledgerId, ledger, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  const [now] = useState(() => new Date().toISOString());
  const earliest = earlierDates(item, ledger, now);
  const reverse = trpc.operation.reverse.useMutation({ onSettled: useRefreshBooks() });
  const form = useForm({
    schema: reversalSchema(item, ledger),
    initial: { reason: "", isEarlier: false, at: earliest ?? nowIn(ledger.timezone) },
    onSubmit: async (request, { idempotencyKey }) => {
      await reverse.mutateAsync({ ledgerId, operationId: item.operationId, idempotencyKey, ...request });
      toast.success(`${item.description} was reversed.`);
      onDone();
    },
  });
  return { form, timezone: ledger.timezone, canBeEarlier: earliest !== undefined, isFuture: item.effectiveAt > now, readOnlyReason };
}
