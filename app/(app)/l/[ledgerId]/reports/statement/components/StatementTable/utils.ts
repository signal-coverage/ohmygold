import type { Statement, StatementRow } from "./types";

export function statementRows({ opening, lines }: Statement): StatementRow[] {
  return [
    { key: "opening", balance: opening },
    // One entry can move the same account twice, as an expense with two lines on one category does.
    ...lines.map((line, index) => ({ key: `${line.entryId}-${index}`, line, balance: line.running })),
  ];
}
