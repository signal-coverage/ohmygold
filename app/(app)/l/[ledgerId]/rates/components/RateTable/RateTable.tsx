"use client";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Table } from "@/components/ui/Table";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { newestFirst, rateLabel, rateText, supersededIds } from "../RatesScreen/utils";
import { SOURCE_TYPES } from "./consts";
import type { RateTableProps } from "./types";

export function RateTable({ rates, onCorrect }: RateTableProps) {
  const { ledger, readOnlyReason } = useCurrentLedger();
  const superseded = supersededIds(rates);
  return (
    <Table
      label="Exchange rates"
      rows={newestFirst(rates)}
      rowKey={(rate) => rate.id}
      emptyContent="No exchange rates yet."
      columns={[
        { id: "rate", header: "Rate", isRowHeader: true, cell: rateText },
        { id: "effective", header: "In force since", cell: (rate) => formatInstant(rate.effectiveAt, ledger.timezone) },
        { id: "source", header: "Source", cell: (rate) => rate.source },
        { id: "type", header: "Type", cell: (rate) => SOURCE_TYPES[rate.sourceType] },
        {
          id: "actions",
          header: "Actions",
          align: "end",
          cell: (rate) =>
            superseded.has(rate.id) ? (
              <Badge>Superseded</Badge>
            ) : (
              <Button size="sm" variant="ghost" ariaLabel={`Correct ${rateLabel(rate, ledger.timezone)}`} disabledReason={readOnlyReason} onPress={() => onCorrect(rate)}>
                Correct
              </Button>
            ),
        },
      ]}
    />
  );
}
