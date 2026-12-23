import type { RouterOutputs } from "@/lib/trpc/client";

export type Statement = RouterOutputs["report"]["statement"];

export interface StatementTableProps {
  statement: Statement;
  accountName: string;
}

export interface StatementRow {
  key: string;
  /** Absent on the opening balance. */
  line?: Statement["lines"][number];
  /** After the line. */
  balance: Statement["opening"];
}

/** One way of measuring the account: in its own currency, or in that of the books. */
export interface Measure {
  id: "native" | "functional";
  currency: string;
  amountHeader: string;
  balanceHeader: string;
}
