import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { INITIAL_VALUES } from "./consts";
import type { CategoryFormProps } from "./types";
import { categorySchema } from "./utils";

export function useCategoryForm({ type, onSaved }: Pick<CategoryFormProps, "type" | "onSaved">) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const utils = trpc.useUtils();
  // Settled, not only succeeded: when the reply is lost the category may exist all the same. Returned, so the list
  // already has the new one when `onSaved` names it.
  const create = trpc.category.create.useMutation({ onSettled: () => utils.category.list.invalidate() });
  const form = useForm({
    schema: categorySchema,
    initial: INITIAL_VALUES,
    onSubmit: async (category) => {
      const { id } = await create.mutateAsync({ ...category, ledgerId, type });
      onSaved(id);
    },
  });
  return { form, readOnlyReason };
}
