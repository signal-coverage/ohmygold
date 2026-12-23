import type { ReactNode } from "react";

export interface TableColumn<Row> {
  id: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** `end` for amounts, so the decimals line up. */
  align?: "start" | "end";
  /** The column that names the row. */
  isRowHeader?: boolean;
}

export interface TableProps<Row> {
  /** The table's accessible name. */
  label: string;
  columns: readonly TableColumn<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Shown instead of rows when there are none. */
  emptyContent?: ReactNode;
  /** A last row, by column id, for totals. */
  footer?: Record<string, ReactNode>;
}
