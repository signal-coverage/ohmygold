import { z } from "zod";
import { useToast } from "@/components/ui/Toast";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import type { RemoveCategoryFormProps } from "./types";

export function useRemoveCategoryForm({ category, onDone }: RemoveCategoryFormProps) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const toast = useToast();
  // Settled: a refusal means the counts on screen are out of date.
  const remove = trpc.category.remove.useMutation({ onSettled: useRefreshBooks() });
  const form = useForm({
    schema: z.object({}),
    initial: {},
    onSubmit: async () => {
      await remove.mutateAsync({ ledgerId, categoryId: category.id });
      toast.success(`Se eliminó ${category.name}.`);
      onDone();
    },
  });
  return { form, readOnlyReason };
}
