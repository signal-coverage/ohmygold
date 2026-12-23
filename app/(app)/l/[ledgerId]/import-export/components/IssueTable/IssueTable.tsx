"use client";

import { Table } from "@/components/ui/Table";
import type { IssueTableProps } from "./types";

/** Where each problem of a workbook is. A problem of a whole sheet or file has no row or column. */
export function IssueTable({ issues }: IssueTableProps) {
  return (
    <Table
      label="Problemas en el archivo"
      rows={issues.map((issue, index) => ({ ...issue, key: String(index) }))}
      rowKey={(row) => row.key}
      columns={[
        { id: "sheet", header: "Hoja", isRowHeader: true, cell: (row) => row.sheet },
        { id: "row", header: "Fila", cell: (row) => row.row ?? "Ninguna" },
        { id: "column", header: "Columna", cell: (row) => row.column ?? "Ninguna" },
        { id: "problem", header: "Problema", cell: (row) => row.message },
      ]}
    />
  );
}
