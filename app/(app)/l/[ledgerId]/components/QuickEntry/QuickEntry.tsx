"use client";

import { DuplicateWarning } from "@/components/DuplicateWarning";
import { QueryState } from "@/components/QueryState";
import { Tabs } from "@/components/ui/Tabs";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { HomeSection } from "../HomeSection";
import { EntryForm } from "./components/EntryForm";
import { TABS } from "./consts";
import { useQuickEntry, useShowOnEdit } from "./hooks";
import type { QuickEntryTab } from "./types";

/** The home's third column: an expense, an income, a transfer or a conversion, recorded in a few seconds. */
export function QuickEntry() {
  const { tab, setTab, editing, accounts, categories, editStarts, isDuplicate } = useQuickEntry();
  const { ledgerId } = useCurrentLedger();
  const panel = useShowOnEdit(editStarts);
  return (
    <HomeSection ref={panel} title={editing === undefined ? "Nuevo movimiento" : "Editar movimiento"}>
      {isDuplicate && <DuplicateWarning journalPath={ledgerPath(ledgerId, "/journal")} />}
      <QueryState query={accounts} loadingLabel="Cargando las cuentas" errorTitle="No se pudieron cargar las cuentas">
        {() => (
          <QueryState query={categories} loadingLabel="Cargando las categorías" errorTitle="No se pudieron cargar las categorías">
            {() => <Tabs label="Tipo de movimiento" items={TABS.map((item) => ({ ...item, content: <EntryForm /> }))} selected={tab} onChange={(id) => setTab(id as QuickEntryTab)} isFitted />}
          </QueryState>
        )}
      </QueryState>
    </HomeSection>
  );
}
