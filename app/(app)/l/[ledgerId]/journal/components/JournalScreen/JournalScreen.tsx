"use client";

import { ErrorState } from "@/components/ErrorState";
import { PageHeader } from "@/components/PageHeader";
import { QueryState } from "@/components/QueryState";
import { TextLink } from "@/components/TextLink";
import { Button } from "@/components/ui/Button";
import { submitErrorMessage } from "@/lib/forms/errors";
import { CategoryDialog } from "../CategoryDialog";
import { CategoryFilter } from "../CategoryFilter";
import { CorrectDialog } from "../CorrectDialog";
import { FilterBar } from "../FilterBar";
import { JournalTable } from "../JournalTable";
import { ReverseDialog } from "../ReverseDialog";
import { useJournalScreen } from "./hooks";
import { MORE, SCREEN } from "./styles";

export function JournalScreen() {
  const { newOperationPath, accounts, categories, journal, filters, setFilters, filterBarKey, isFiltered, categoryFilter, reversals, reversal, correction, categoryChange } =
    useJournalScreen();
  return (
    <div className={SCREEN}>
      <PageHeader
        title="Movimientos"
        description="Todo lo registrado, de lo más nuevo a lo más antiguo. Nada se borra: si algo se corrige o se edita, el original queda en el historial."
        actions={<TextLink href={newOperationPath}>Nueva operación</TextLink>}
      />
      <FilterBar key={filterBarKey} accounts={accounts.data ?? []} filters={filters} onChange={setFilters} />
      {categoryFilter !== undefined && <CategoryFilter {...categoryFilter} />}
      <QueryState query={journal} loadingLabel="Cargando los movimientos" errorTitle="No se pudieron cargar los movimientos">
        {({ pages }) => (
          <>
            <JournalTable
              items={pages.flatMap((page) => page.items)}
              reversals={reversals}
              isFiltered={isFiltered}
              onReverse={reversal.open}
              onCorrect={correction.open}
              onChangeCategory={categoryChange.open}
            />
            {journal.isFetchNextPageError && <ErrorState title="No se pudieron cargar las siguientes operaciones" message={submitErrorMessage(journal.error)} />}
            {journal.hasNextPage && (
              <div className={MORE}>
                <Button variant="secondary" isLoading={journal.isFetchingNextPage} onPress={() => void journal.fetchNextPage()}>
                  Cargar más
                </Button>
              </div>
            )}
          </>
        )}
      </QueryState>
      <ReverseDialog item={reversal.subject} onClose={reversal.close} />
      <CorrectDialog item={correction.subject} accounts={accounts} categories={categories} onClose={correction.close} />
      <CategoryDialog item={categoryChange.subject} categories={categories} onClose={categoryChange.close} />
    </div>
  );
}
