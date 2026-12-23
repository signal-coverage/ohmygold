"use client";

import { ErrorState } from "@/components/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { Button } from "@/components/ui/Button";
import { submitErrorMessage } from "@/lib/forms/errors";
import { CorrectDialog } from "../CorrectDialog";
import { FilterBar } from "../FilterBar";
import { JournalTable } from "../JournalTable";
import { ReverseDialog } from "../ReverseDialog";
import { useJournalScreen } from "./hooks";
import { MORE, SCREEN } from "./styles";

export function JournalScreen() {
  const { accounts, journal, filters, setFilters, reversals, reversal, correction } = useJournalScreen();
  return (
    <div className={SCREEN}>
      <PageHeader title="Journal" description="Everything recorded, newest first. Nothing here is edited or deleted: a mistake is reversed or corrected, and both stay." />
      <FilterBar accounts={accounts.data ?? []} filters={filters} onChange={setFilters} />
      <QueryState query={journal} loadingLabel="Loading the journal" errorTitle="The journal could not be loaded">
        {({ pages }) => (
          <>
            <JournalTable
              items={pages.flatMap((page) => page.items)}
              reversals={reversals}
              isFiltered={Object.values(filters).some((value) => value !== undefined)}
              onReverse={reversal.open}
              onCorrect={correction.open}
            />
            {journal.isFetchNextPageError && <ErrorState title="The next operations could not be loaded" message={submitErrorMessage(journal.error)} />}
            {journal.hasNextPage && (
              <div className={MORE}>
                <Button variant="secondary" isLoading={journal.isFetchingNextPage} onPress={() => void journal.fetchNextPage()}>
                  Load more
                </Button>
              </div>
            )}
          </>
        )}
      </QueryState>
      <ReverseDialog item={reversal.subject} onClose={reversal.close} />
      <CorrectDialog item={correction.subject} accounts={accounts} onClose={correction.close} />
    </div>
  );
}
