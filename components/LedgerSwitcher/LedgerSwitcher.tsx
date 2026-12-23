"use client";

import { TextLink } from "@/components/TextLink";
import { Select } from "@/components/ui/Select";
import { Spinner } from "@/components/ui/Spinner";
import { trpc } from "@/lib/trpc/client";
import { useSwitchLedger } from "./hooks";
import { FIELD, NOTE, ROW } from "./styles";
import { toOptions } from "./utils";

export function LedgerSwitcher() {
  const { data: ledgers, isError } = trpc.ledger.list.useQuery();
  const { ledgerId, switchTo } = useSwitchLedger();
  return (
    <div className={ROW}>
      {ledgers === undefined && !isError && <Spinner size="sm" label="Cargando libros" />}
      {ledgers === undefined && isError && <span className={NOTE}>No se pudieron cargar los libros</span>}
      {ledgers?.length === 0 && <span className={NOTE}>Todavía no hay libros</span>}
      {ledgers !== undefined && ledgers.length > 0 && (
        <div className={FIELD}>
          <Select label="Libro" isLabelHidden placeholder="Elija un libro" options={toOptions(ledgers)} value={ledgerId ?? null} onChange={switchTo} />
        </div>
      )}
      <TextLink href="/ledgers/new">Nuevo libro</TextLink>
    </div>
  );
}
