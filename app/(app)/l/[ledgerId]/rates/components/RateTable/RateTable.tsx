"use client";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Table";
import { formatInstant, rateText } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { newestFirst, rateLabel, supersededIds } from "../RatesScreen/utils";
import { SOURCE_TYPES } from "./consts";
import type { RateTableProps } from "./types";

export function RateTable({ rates, onCorrect }: RateTableProps) {
  const { readOnlyReason } = useCurrentLedger();
  const superseded = supersededIds(rates);
  return (
    <Table
      label="Tipos de cambio"
      rows={newestFirst(rates)}
      rowKey={(rate) => rate.id}
      emptyContent="Todavía no hay tipos de cambio."
      columns={[
        { id: "rate", header: "Cotización", isRowHeader: true, cell: rateText },
        { id: "effective", header: "Vigente desde", cell: (rate) => formatInstant(rate.effectiveAt) },
        { id: "source", header: "Fuente", cell: (rate) => rate.source },
        { id: "type", header: "Tipo", cell: (rate) => SOURCE_TYPES[rate.sourceType] },
        {
          id: "actions",
          header: "Acciones",
          align: "end",
          cell: (rate) =>
            superseded.has(rate.id) ? (
              <Badge>Reemplazado</Badge>
            ) : (
              <Button size="sm" variant="ghost" ariaLabel={`Corregir ${rateLabel(rate)}`} disabledReason={readOnlyReason} onPress={() => onCorrect(rate)}>
                Corregir
              </Button>
            ),
        },
      ]}
    />
  );
}
