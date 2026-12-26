"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { formatMonth } from "@/lib/format";
import type { MonthTableProps } from "./types";

/** One row per month and a total, all in one currency. */
export function MonthTable<Id extends string>({ label, currency, columns, months, total }: MonthTableProps<Id>) {
  const amount = (value: string, signDisplay?: "always") => <LedgerAmount value={value} currency={currency} signDisplay={signDisplay} isCurrencyHidden />;
  return (
    <Table
      label={label}
      rows={months}
      rowKey={(row) => row.month}
      columns={[
        {
          id: "month",
          header: "Mes",
          isRowHeader: true,
          cell: (row) => formatMonth(row.month),
        },
        ...columns.map(({ id, header, signDisplay }) => ({
          id,
          header: `${header} (${currency})`,
          align: "end" as const,
          cell: (row: MonthTableProps<Id>["months"][number]) => amount(row[id], signDisplay),
        })),
      ]}
      footer={{
        month: "Total",
        ...Object.fromEntries(columns.map(({ id, signDisplay }) => [id, amount(total[id], signDisplay)])),
      }}
    />
  );
}
