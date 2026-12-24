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
  return { categories, readOnlyReason, type, setType, form, removal };
}
