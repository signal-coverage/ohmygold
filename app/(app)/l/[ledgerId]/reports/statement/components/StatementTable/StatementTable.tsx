"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { formatLocalDate } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { typeLabel } from "@/lib/operations/labels";
import { OPERATION, TYPE } from "./styles";
import type { StatementTableProps } from "./types";
import { statementMeasures, statementRows } from "./utils";

export function StatementTable({ statement, accountName }: StatementTableProps) {
  const measures = statementMeasures(statement.currency, useCurrentLedger().ledger.functionalCurrency);
  return (
    <Table
      label={`Statement of ${accountName}`}
      rows={statementRows(statement)}
      rowKey={(row) => row.key}
      columns={[
        { id: "date", header: "Date", cell: (row) => row.line && formatLocalDate(row.line.date) },
        {
          id: "operation",
          header: "Operation",
          isRowHeader: true,
          cell: ({ line }) =>
            line === undefined ? (
              "Opening balance"
            ) : (
              <span className={OPERATION}>
                <span>{line.description}</span>
                <span className={TYPE}>{typeLabel(line.type)}</span>
              </span>
            ),
        },
        ...measures.flatMap(({ id, amountHeader, balanceHeader, currency }) => [
          {
            id: `${id}-amount`,
            header: amountHeader,
            align: "end" as const,
            cell: (row: ReturnType<typeof statementRows>[number]) => row.line && <LedgerAmount value={row.line[id]} currency={currency} signDisplay="always" isCurrencyHidden />,
          },
          {
            id: `${id}-balance`,
            header: balanceHeader,
            align: "end" as const,
            cell: (row: ReturnType<typeof statementRows>[number]) => <LedgerAmount value={row.balance[id]} currency={currency} isCurrencyHidden />,
          },
        ]),
      ]}
      footer={{
        operation: "Closing balance",
        ...Object.fromEntries(measures.map(({ id, currency }) => [`${id}-balance`, <LedgerAmount key={id} value={statement.closing[id]} currency={currency} isCurrencyHidden />])),
      }}
    />
  );
}
