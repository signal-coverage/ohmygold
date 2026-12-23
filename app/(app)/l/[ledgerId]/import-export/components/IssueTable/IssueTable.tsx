"use client";

import { Table } from "@/components/ui/Table";
import type { IssueTableProps } from "./types";

/** Where each problem of a workbook is. A problem of a whole sheet or file has no row or column. */
export function IssueTable({ issues }: IssueTableProps) {
  return (
    <Table
      label="Problems in the file"
      rows={issues.map((issue, index) => ({ ...issue, key: String(index) }))}
      rowKey={(row) => row.key}
      columns={[
        { id: "sheet", header: "Sheet", isRowHeader: true, cell: (row) => row.sheet },
        { id: "row", header: "Row", cell: (row) => row.row ?? "None" },
        { id: "column", header: "Column", cell: (row) => row.column ?? "None" },
        { id: "problem", header: "Problem", cell: (row) => row.message },
      ]}
    />
  );
}
