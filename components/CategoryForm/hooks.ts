import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useRefreshBooks } from "@/lib/ledger/refresh";
import { trpc } from "@/lib/trpc/client";
import { INITIAL_VALUES } from "./consts";
import type { CategoryFormProps } from "./types";
import { categorySchema } from "./utils";

export function useCategoryForm({ type, category, onSaved }: Pick<CategoryFormProps, "type" | "category" | "onSaved">) {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const utils = trpc.useUtils();
  // Settled, not only succeeded: when the reply is lost the category may exist all the same. Returned, so the list
  // already has the new one when `onSaved` names it.
  const create = trpc.category.create.useMutation({ onSettled: () => utils.category.list.invalidate() });
  // A new name or look reaches every view that shows movements, not only the list.
  const update = trpc.category.update.useMutation({ onSettled: useRefreshBooks() });
  const form = useForm({
    schema: categorySchema,
    initial: category === undefined ? INITIAL_VALUES : { name: category.name, icon: category.icon, colour: category.colour },
    onSubmit: async (values) => {
      if (category === undefined) {
        const { id } = await create.mutateAsync({ ...values, ledgerId, type });
        onSaved(id);
        return;
      }
      await update.mutateAsync({ ...values, ledgerId, categoryId: category.id });
      onSaved(category.id);
    },
  });
  return { form, readOnlyReason };
}
