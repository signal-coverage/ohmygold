import { useToast } from "@/components/ui/Toast";
import { formatLocalDate } from "@/lib/format";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshLedger } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { LockFormProps, LockValues } from "./types";
import { lockSchema } from "./utils";

export function useLockForm(props: LockFormProps) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  const lock = trpc.ledger.lockPeriod.useMutation({ onSettled: useRefreshLedger() });
  const form = useForm<LockValues>({
    schema: lockSchema(props),
    initial: { date: "" },
    resetOnSuccess: true,
    onSubmit: async ({ date }) => {
      await lock.mutateAsync({ ledgerId, date });
      toast.success(`Bloqueado hasta el ${formatLocalDate(date)}.`);
    },
  });
  return { form, readOnlyReason };
}
