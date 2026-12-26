"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { Table } from "@/components/ui/Table";
import { formatMonth } from "@/lib/format";
import { STRONG } from "./styles";
import type { CategoryTableProps, FigureRow } from "./types";
import { figureRows } from "./utils";

/** Every category by month, the totals, and the unreconciled difference apart: it is in none of them. */
export function CategoryTable(block: CategoryTableProps) {
  const { currency, months } = block;
  const amount = (row: FigureRow, value: string | undefined) => <LedgerAmount value={value ?? "0"} currency={currency} signDisplay={row.signDisplay} isCurrencyHidden />;
  return (
    <Table
      label={`Por categoría en ${currency}`}
      rows={figureRows(block)}
      rowKey={(row) => row.id}
      columns={[
        {
          id: "name",
          header: `Categoría (${currency})`,
          isRowHeader: true,
          cell: (row) => <span className={row.isTotal ? STRONG : undefined}>{row.name}</span>,
        },
        ...months.map(({ month }) => ({ id: month, header: formatMonth(month), align: "end" as const, cell: (row: FigureRow) => amount(row, row.byMonth[month]) })),
        { id: "total", header: "Total", align: "end", cell: (row) => amount(row, row.total) },
      ]}
    />
  );
}
