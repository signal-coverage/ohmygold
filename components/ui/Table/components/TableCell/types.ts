import type { ReactNode } from "react";

export interface TableCellProps {
  children: ReactNode;
  align?: "start" | "end";
  isRowHeader?: boolean;
}
