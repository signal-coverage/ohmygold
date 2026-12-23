"use client";

import { Table as HeroTable } from "@heroui/react";
import { TableCell } from "./components/TableCell";
import { cellAlign, EMPTY_CELL, FOOTER_ROW, heroTable } from "./styles";
import type { TableProps } from "./types";

/**
 * A native table in HeroUI's clothes. HeroUI's own `Table.Content` is an interactive ARIA grid without `scope` on its
 * headers; these tables are read, not navigated cell by cell.
 */
export function Table<Row>({ label, columns, rows, rowKey, emptyContent = "Nada para mostrar", footer }: TableProps<Row>) {
  return (
    <HeroTable>
      <HeroTable.ScrollContainer>
        <table aria-label={label} className={heroTable.content()}>
          <thead className={heroTable.header()}>
            <tr>
              {columns.map((column) => (
                <th key={column.id} scope="col" className={heroTable.column({ className: cellAlign({ align: column.align }) })}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={heroTable.body()}>
            {rows.length === 0 && (
              <tr className={heroTable.row()}>
                <td colSpan={columns.length} className={heroTable.cell({ className: EMPTY_CELL })}>
                  {emptyContent}
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={rowKey(row)} className={heroTable.row()}>
                {columns.map((column) => (
                  <TableCell key={column.id} align={column.align} isRowHeader={column.isRowHeader}>
                    {column.cell(row)}
                  </TableCell>
                ))}
              </tr>
            ))}
          </tbody>
          {footer !== undefined && (
            <tfoot>
              <tr className={FOOTER_ROW}>
                {columns.map((column) => (
                  <TableCell key={column.id} align={column.align} isRowHeader={column.isRowHeader}>
                    {footer[column.id]}
                  </TableCell>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </HeroTable.ScrollContainer>
    </HeroTable>
  );
}
