"use client";

import { LedgerAmount } from "@/components/LedgerAmount";
import { PartialLabel } from "@/components/PartialLabel";
import { Table } from "@/components/ui/Table";
import { formatMonth } from "@/lib/format";
import { STRONG } from "./styles";
import type { CategoryTableProps, FigureRow } from "./types";
import { figureRows } from "./utils";

/** Every category by month, the totals, and realized FX apart: it is no category's result. */
export function CategoryTable({ report }: CategoryTableProps) {
  const { displayCurrency, months } = report;
  const amount = (row: FigureRow, value: string | undefined) => {
    // No figure on a line that misses one may be the one it misses.
    if (value === undefined && row.isIncomplete) return "Sin valuar";
    return <LedgerAmount value={value ?? "0"} currency={displayCurrency} signDisplay={row.signDisplay} isCurrencyHidden />;
  };
  return (
    <Table
      label="Por categoría"
      rows={figureRows(report)}
      rowKey={(row) => row.id}
      columns={[
        {
          id: "name",
          header: `Categoría (${displayCurrency})`,
          isRowHeader: true,
          cell: (row) => (
            <span className={row.isTotal ? STRONG : undefined}>
              <PartialLabel isIncomplete={row.isIncomplete}>{row.name}</PartialLabel>
            </span>
          ),
        },
        ...months.map(({ month }) => ({ id: month, header: formatMonth(month), align: "end" as const, cell: (row: FigureRow) => amount(row, row.byMonth[month]) })),
        { id: "total", header: "Total", align: "end", cell: (row) => amount(row, row.total) },
      ]}
    />
  );
}
