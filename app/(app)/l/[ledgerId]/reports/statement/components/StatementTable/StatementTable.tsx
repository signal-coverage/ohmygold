"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { formatLocalDate } from "@/lib/format";
import { typeLabel } from "@/lib/operations/labels";
import { OPERATION, TYPE } from "./styles";
import type { StatementTableProps } from "./types";
import { statementRows } from "./utils";

export function StatementTable({ statement, accountName, currency }: StatementTableProps) {
  return (
    <Table
      label={`Extracto de ${accountName}`}
      rows={statementRows(statement)}
      rowKey={(row) => row.key}
      columns={[
        { id: "date", header: "Fecha", cell: (row) => row.line && formatLocalDate(row.line.date) },
        {
          id: "operation",
          header: "Operación",
          isRowHeader: true,
          cell: ({ line }) =>
            line === undefined ? (
              "Saldo inicial"
            ) : (
              <span className={OPERATION}>
                <span>{line.description}</span>
                <span className={TYPE}>{typeLabel(line.type)}</span>
              </span>
            ),
        },
        {
          id: "amount",
          header: `Importe (${currency})`,
          align: "end",
          cell: ({ line }) => line && <LedgerAmount value={line.amount} currency={currency} signDisplay="always" isCurrencyHidden />,
        },
        {
          id: "balance",
          header: `Saldo (${currency})`,
          align: "end",
          cell: (row) => <LedgerAmount value={row.balance} currency={currency} isCurrencyHidden />,
        },
      ]}
      footer={{ operation: "Saldo final", balance: <LedgerAmount value={statement.closing} currency={currency} isCurrencyHidden /> }}
    />
  );
}
