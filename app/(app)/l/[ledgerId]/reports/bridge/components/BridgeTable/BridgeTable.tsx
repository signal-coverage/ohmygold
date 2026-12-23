"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { PartialLabel } from "@/components/PartialLabel";
import { Table } from "@/components/ui/Table";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { NOT_AVAILABLE } from "./consts";
import type { BridgeTableProps } from "./types";
import { bridgeRows } from "./utils";

export function BridgeTable({ bridge }: BridgeTableProps) {
  const { timezone } = useCurrentLedger().ledger;
  return (
    <Table
      label="Net worth bridge"
      rows={bridgeRows(bridge, timezone)}
      rowKey={(row) => row.id}
      columns={[
        { id: "part", header: "Part", isRowHeader: true, cell: (row) => <PartialLabel isIncomplete={row.isIncomplete}>{row.name}</PartialLabel> },
        {
          id: "amount",
          header: `Amount (${bridge.currency})`,
          align: "end",
          cell: ({ value, isChange }) =>
            value === null ? NOT_AVAILABLE : <LedgerAmount value={value} currency={bridge.currency} signDisplay={isChange ? "always" : undefined} isCurrencyHidden />,
        },
      ]}
    />
  );
}
