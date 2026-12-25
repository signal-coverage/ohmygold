import { useState } from "react";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";
import { useDialog } from "@/lib/ui/dialog";
import type { CategoryType } from "@/server/application/categories/consts";
import type { Category, CategoryFormStart } from "./types";

export function useCategoriesScreen() {
  const { ledgerId, readOnlyReason } = useCurrentLedger();
  const categories = trpc.category.list.useQuery({ ledgerId });
  // The open tab also says which list a new category joins.
  const [type, setType] = useState<CategoryType>("EXPENSE");
  const form = useDialog<CategoryFormStart>();
  const removal = useDialog<Category>();
  // The dialog opens with what was on screen, and follows the list: a refused removal reads it again, with its movements.
  const removing = categories.data?.find((category) => category.id === removal.subject?.id) ?? removal.subject;
  return { categories, readOnlyReason, type, setType, form, removal, removing };
}
