"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { PartialLabel } from "@/components/PartialLabel";
import { Badge } from "@/components/ui/Badge";
import { Table } from "@/components/ui/Table";
import { KIND_NAMES } from "./consts";
import type { NetWorthTableProps } from "./types";
import { rateUsed } from "./utils";

export function NetWorthTable({ report }: NetWorthTableProps) {
  const { displayCurrency, lines, total, complete } = report;
  return (
    <Table
      label="Net worth"
      rows={lines}
      rowKey={(line) => line.accountId}
      emptyContent="No account had a balance then."
      columns={[
        { id: "account", header: "Account", isRowHeader: true, cell: (line) => line.name },
        { id: "kind", header: "Kind", cell: (line) => KIND_NAMES[line.kind] ?? line.kind },
        { id: "native", header: "Balance", align: "end", cell: (line) => <LedgerAmount value={line.native} currency={line.currency} /> },
        { id: "rate", header: "Rate used", align: "end", cell: (line) => rateUsed(line, displayCurrency) },
        {
          id: "value",
          header: `Value (${displayCurrency})`,
          align: "end",
          cell: ({ value }) => (value === undefined ? <Badge tone="warning">Not valued</Badge> : <LedgerAmount value={value} currency={displayCurrency} isCurrencyHidden />),
        },
      ]}
      footer={{
        account: <PartialLabel isIncomplete={!complete}>Total</PartialLabel>,
        value: <LedgerAmount value={total} currency={displayCurrency} isCurrencyHidden />,
      }}
    />
  );
}
