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
  const [filters, setFilters] = useState<JournalFilters>({});
  const accounts = trpc.account.list.useQuery({ ledgerId });
  const categories = trpc.category.list.useQuery({ ledgerId });
  const journal = trpc.operation.journal.useInfiniteQuery({ ledgerId, ...defined(filters) }, { getNextPageParam: (page) => page.nextCursor });
  const later = useLaterReversals(filters);
  const items = [...(journal.data?.pages ?? []), ...later.pages].flatMap((page) => page.items);
  return {
    newOperationPath: ledgerPath(ledgerId, "/operations/new"),
    accounts,
    categories,
    journal,
    filters,
    setFilters,
    reversals: { byOriginal: reversalsIn(items), isComplete: later.isComplete },
    reversal: useDialog<JournalItem>(),
    correction: useDialog<JournalItem>(),
    categoryChange: useDialog<JournalItem>(),
  };
}

/**
 * A reversal is recorded after its original, so newest first always brings it along, unless the filter ends before its
 * date. Then the days after the filter are read too: showing a reversed operation as in force would be wrong.
 */
function useLaterReversals({ to, accountId }: JournalFilters) {
  const { ledgerId } = useCurrentLedger();
  const isNeeded = to !== undefined;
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
