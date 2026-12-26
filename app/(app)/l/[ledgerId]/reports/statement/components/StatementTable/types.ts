import type { RouterOutputs } from "@/lib/trpc/client";

export type Statement = RouterOutputs["report"]["statement"];

export interface StatementTableProps {
  statement: Statement;
  accountName: string;
  /** The account's own, in which every figure is. */
  currency: string;
}

export interface StatementRow {
  key: string;
  /** Absent on the opening balance. */
  line?: Statement["lines"][number];
  /** After the line. */
  balance: string;
}
