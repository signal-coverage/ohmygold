import { z } from "zod";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { useQuickEntry } from "../../../QuickEntry";
import type { RemoveFormProps } from "./types";
import { dateWarning } from "./utils";

export function useRemoveForm({ movement, onDone }: RemoveFormProps) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const { forgetRemoved } = useQuickEntry();
  const toast = useToast();
  const remove = trpc.wallet.remove.useMutation({ onSettled: useRefreshBooks() });
  // Nothing is typed: the form is there for its one key, so a retry annuls once.
  const form = useForm({
    schema: z.object({}),
    initial: {},
    canConfirmBelowZero: true,
    onSubmit: async (_, { idempotencyKey, confirmed }) => {
      await remove.mutateAsync({ ledgerId, operationId: movement.operationId, idempotencyKey, confirmed });
      toast.success("Movimiento anulado");
      forgetRemoved(movement.operationId);
      onDone();
    },
  });
  return { form, warning: dateWarning(movement), readOnlyReason };
}
