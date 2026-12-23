"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { PartialLabel } from "@/components/PartialLabel";
import { Table } from "@/components/ui/Table";
import { formatMonth } from "@/lib/format";
import type { MonthTableProps } from "./types";

/** One row per month and a total, all in one currency. */
export function MonthTable<Id extends string>({ label, currency, columns, months, total, incompleteMonths }: MonthTableProps<Id>) {
  const amount = (value: string, signDisplay?: "always") => <LedgerAmount value={value} currency={currency} signDisplay={signDisplay} isCurrencyHidden />;
  return (
    <Table
      label={label}
      rows={months}
      rowKey={(row) => row.month}
      columns={[
        {
          id: "month",
          header: "Month",
          isRowHeader: true,
          cell: (row) => <PartialLabel isIncomplete={incompleteMonths?.has(row.month) ?? false}>{formatMonth(row.month)}</PartialLabel>,
        },
        ...columns.map(({ id, header, signDisplay }) => ({
          id,
          header: `${header} (${currency})`,
          align: "end" as const,
          cell: (row: MonthTableProps<Id>["months"][number]) => amount(row[id], signDisplay),
        })),
      ]}
      footer={{
        month: <PartialLabel isIncomplete={(incompleteMonths?.size ?? 0) > 0}>Total</PartialLabel>,
        ...Object.fromEntries(columns.map(({ id, signDisplay }) => [id, amount(total[id], signDisplay)])),
      }}
    />
  );
}
