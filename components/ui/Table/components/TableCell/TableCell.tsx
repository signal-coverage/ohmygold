import { cellAlign, heroTable } from "../../styles";
import type { TableCellProps } from "./types";

export function TableCell({ children, align, isRowHeader = false }: TableCellProps) {
  const className = heroTable.cell({ className: cellAlign({ align }) });
  return isRowHeader ? (
    <th scope="row" className={className}>
      {children}
    </th>
  ) : (
    <td className={className}>{children}</td>
  );
}
