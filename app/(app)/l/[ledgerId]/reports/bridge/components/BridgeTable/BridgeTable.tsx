"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { PartialLabel } from "@/components/PartialLabel";
import { Table } from "@/components/ui/Table";
import { NOT_AVAILABLE } from "./consts";
import type { BridgeTableProps } from "./types";
import { bridgeRows } from "./utils";

export function BridgeTable({ bridge }: BridgeTableProps) {
  return (
    <Table
      label="Variación del patrimonio"
      rows={bridgeRows(bridge)}
      rowKey={(row) => row.id}
      columns={[
        { id: "part", header: "Concepto", isRowHeader: true, cell: (row) => <PartialLabel isIncomplete={row.isIncomplete}>{row.name}</PartialLabel> },
        {
          id: "amount",
          header: `Importe (${bridge.currency})`,
          align: "end",
          cell: ({ value, isChange }) =>
            value === null ? NOT_AVAILABLE : <LedgerAmount value={value} currency={bridge.currency} signDisplay={isChange ? "always" : undefined} isCurrencyHidden />,
        },
      ]}
    />
  );
}
