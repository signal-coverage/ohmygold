import { useToast } from "@/components/ui/Toast";
import { formatLocalDate } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { ownerOnlyReason } from "@/lib/ledger/access";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshLedger } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { ReopenFormProps, ReopenValues } from "./types";
import { reopenSchema } from "./utils";

export function useReopenForm({ lockedThrough, onDone }: ReopenFormProps) {
  const current = useCurrentLedger();
  const toast = useToast();
  const reopen = trpc.ledger.reopenPeriod.useMutation({ onSettled: useRefreshLedger() });
  const form = useForm<ReopenValues>({
    schema: reopenSchema(lockedThrough),
    initial: { date: "", reason: "" },
    onSubmit: async ({ date, reason }) => {
      await reopen.mutateAsync({ ledgerId: current.ledgerId, date, reason });
      toast.success(`Período reabierto. La contabilidad sigue bloqueada hasta el ${formatLocalDate(date)}.`);
      onDone();
    },
  });
  return { form, disabledReason: ownerOnlyReason(current, "reabrir un período") };
}
