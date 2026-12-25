"use client";

import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Table";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { isCategoryType } from "@/server/application/categories/consts";
import { JournalEntry } from "../JournalEntry";
import { titleOf } from "../JournalScreen/utils";
import { Movements } from "./components/Movements";
import { ACTIONS } from "./styles";
import type { JournalTableProps } from "./types";

export function JournalTable({ items, reversals, isFiltered, onReverse, onCorrect, onChangeCategory }: JournalTableProps) {
  const { readOnlyReason } = useCurrentLedger();
  const loaded = new Set(items.map((item) => item.operationId));
  const disabledReason = readOnlyReason ?? (reversals.isComplete ? undefined : "Comprobando si ya fue anulada.");
  return (
    <Table
      label="Movimientos"
      rows={items}
      rowKey={(item) => item.entryId}
      emptyContent={isFiltered ? "Nada coincide con estos filtros." : "Todavía no se registró nada."}
      columns={[
        {
          id: "operation",
          header: "Operación",
          isRowHeader: true,
          cell: (item) => <JournalEntry item={item} reversal={reversals.byOriginal.get(item.operationId)} isLoaded={(operationId) => loaded.has(operationId)} />,
        },
        { id: "movements", header: "Movimientos (+ débito, - crédito)", cell: (item) => <Movements postings={item.postings} /> },
        {
          id: "actions",
          header: "Acciones",
          align: "end",
          cell: (item) =>
            item.kind === "POSTING" &&
            !reversals.byOriginal.has(item.operationId) && (
              <div className={ACTIONS}>
                <Button size="sm" variant="ghost" ariaLabel={`Corregir ${titleOf(item)}`} disabledReason={disabledReason} onPress={() => onCorrect(item)}>
                  Corregir
                </Button>
                {isCategoryType(item.type) && (
                  <Button size="sm" variant="ghost" ariaLabel={`Cambiar categoría de ${titleOf(item)}`} disabledReason={disabledReason} onPress={() => onChangeCategory(item)}>
                    Cambiar categoría
                  </Button>
                )}
                <Button size="sm" variant="ghost" ariaLabel={`Anular ${titleOf(item)}`} disabledReason={disabledReason} onPress={() => onReverse(item)}>
                  Anular
                </Button>
              </div>
            ),
        },
      ]}
    />
  );
}
