import { formSchema } from "@/lib/forms/checker";
import { useForm } from "@/lib/forms/useForm";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { useAssignCategory } from "../../hooks";
import type { CategoryChangeFormProps, CategoryChangeValues } from "./types";

export function useCategoryChange({ item, categories, onDone }: CategoryChangeFormProps) {
  const { readOnlyReason } = useCurrentLedger();
  const options = categories.filter((category) => category.type === item.type).map(({ id, name }) => ({ value: id, label: name }));
  const ids = options.map((option) => option.value);
  const assignCategory = useAssignCategory(item, onDone);
  const form = useForm<CategoryChangeValues, string>({
    schema: formSchema<CategoryChangeValues, string>((values, check) => check.choice("categoryId", values.categoryId, ids, "Elija una categoría.")),
    initial: { categoryId: item.category?.id ?? null },
    onSubmit: assignCategory,
  });
  return { form, options, readOnlyReason };
}
