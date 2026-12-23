import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { ownerOnlyReason } from "@/lib/ledger/access";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshLedger } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { ArchiveFormProps } from "./types";
import { archiveSchema } from "./utils";

export function useArchiveForm({ onDone }: ArchiveFormProps) {
  const current = useCurrentLedger();
  const { name } = current.ledger;
  const toast = useToast();
  const archive = trpc.ledger.archive.useMutation({ onSettled: useRefreshLedger() });
  const form = useForm({
    schema: archiveSchema(name),
    initial: { name: "" },
    onSubmit: async () => {
      await archive.mutateAsync({ ledgerId: current.ledgerId });
      toast.success(`${name} was archived.`);
      onDone();
    },
  });
  return { form, ledgerName: name, disabledReason: ownerOnlyReason(current, "archive a ledger") };
}
