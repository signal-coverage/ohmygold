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
      label="Patrimonio neto"
      rows={lines}
      rowKey={(line) => line.accountId}
      emptyContent="Ninguna cuenta tenía saldo entonces."
      columns={[
        { id: "account", header: "Cuenta", isRowHeader: true, cell: (line) => line.name },
        { id: "kind", header: "Clase", cell: (line) => KIND_NAMES[line.kind] ?? line.kind },
        { id: "native", header: "Saldo", align: "end", cell: (line) => <LedgerAmount value={line.native} currency={line.currency} /> },
        { id: "rate", header: "Tipo de cambio usado", align: "end", cell: (line) => rateUsed(line, displayCurrency) },
        {
          id: "value",
          header: `Valor (${displayCurrency})`,
          align: "end",
          cell: ({ value }) => (value === undefined ? <Badge tone="warning">Sin valuar</Badge> : <LedgerAmount value={value} currency={displayCurrency} isCurrencyHidden />),
        },
      ]}
      footer={{
        account: <PartialLabel isIncomplete={!complete}>Total</PartialLabel>,
        value: <LedgerAmount value={total} currency={displayCurrency} isCurrencyHidden />,
      }}
    />
  );
}
