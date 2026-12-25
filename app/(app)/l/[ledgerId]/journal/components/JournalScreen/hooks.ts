import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { addDays } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { trpc } from "@/lib/trpc/client";
import { useDialog } from "@/lib/ui/dialog";
import type { JournalFilters, JournalItem } from "./types";
import { defined, reversalsIn } from "./utils";

/** The most the API gives at once. */
const FULL_PAGE = 200;

export function useJournalScreen() {
  const { ledgerId } = useCurrentLedger();
  const { categoryId, filters, setFilters, filterBarKey, clearCategory } = useJournalFilters(ledgerId);
  const applied = { ...filters, categoryId };
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const categories = trpc.category.list.useQuery({ ledgerId });
  const journal = trpc.operation.journal.useInfiniteQuery({ ledgerId, ...defined(applied) }, { getNextPageParam: (page) => page.nextCursor });
  const later = useLaterReversals(applied);
  const items = [...(journal.data?.pages ?? []), ...later.pages].flatMap((page) => page.items);
  return {
    newOperationPath: ledgerPath(ledgerId, "/operations/new"),
    accounts,
    categories,
    journal,
    filters,
    setFilters,
    filterBarKey,
    isFiltered: Object.values(applied).some((value) => value !== undefined),
    categoryFilter: categoryId === undefined ? undefined : { category: categories.data?.find((c) => c.id === categoryId), onClear: clearCategory },
    reversals: { byOriginal: reversalsIn(items), isComplete: later.isComplete },
    reversal: useDialog<JournalItem>(),
    correction: useDialog<JournalItem>(),
    categoryChange: useDialog<JournalItem>(),
  };
}

/**
 * The category comes from the address, the other filters from the bar. When a category arrives, the others are dropped:
 * the router keeps this page's state, and they would hide some of the movements that the link promised.
 */
function useJournalFilters(ledgerId: string) {
  const router = useRouter();
  const categoryId = useSearchParams().get("category") || undefined;
  const [filters, setFilters] = useState<JournalFilters>({});
  const [shown, setShown] = useState({ categoryId, arrivals: 0 });
  if (shown.categoryId !== categoryId) {
    const hasArrived = categoryId !== undefined;
    setShown({ categoryId, arrivals: shown.arrivals + (hasArrived ? 1 : 0) });
    if (hasArrived) setFilters({});
  }
  return {
    categoryId,
    filters,
    setFilters,
    /** A new one empties the bar's fields. */
    filterBarKey: shown.arrivals,
    clearCategory: () => router.replace(ledgerPath(ledgerId, "/journal")),
  };
}

/**
 * A reversal is recorded after its original, so newest first always brings it along, unless the filter ends before its
 * date. Then the days after the filter are read too: showing a reversed operation as in force would be wrong. A
 * category's movements are all in force, so they need no such reading.
 */
function useLaterReversals({ to, accountId, categoryId }: JournalFilters & { categoryId?: string }) {
  const { ledgerId } = useCurrentLedger();
  const isNeeded = to !== undefined && categoryId === undefined;
  const { data, hasNextPage, isFetching, isError, fetchNextPage } = trpc.operation.journal.useInfiniteQuery(
    { ledgerId, limit: FULL_PAGE, ...defined({ accountId, from: isNeeded ? addDays(to, 1) : undefined }) },
    { getNextPageParam: (page) => page.nextCursor, enabled: isNeeded },
  );
  useEffect(() => {
    if (isNeeded && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [isNeeded, hasNextPage, isFetching, isError, fetchNextPage]);
  return {
    pages: isNeeded ? (data?.pages ?? []) : [],
    // When they cannot be read, the server still refuses to reverse anything twice.
    isComplete: !isNeeded || isError || (data !== undefined && !hasNextPage),
  };
}
