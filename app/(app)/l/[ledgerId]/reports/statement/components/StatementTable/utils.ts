import type { Measure, Statement, StatementRow } from "./types";

export function statementRows({ opening, lines }: Statement): StatementRow[] {
  return [
    { key: "opening", balance: opening },
    // One entry can move the same account twice, as a transfer and its fee do.
    ...lines.map((line, index) => ({ key: `${line.entryId}-${index}`, line, balance: { native: line.runningNative, functional: line.runningFunctional } })),
  ];
}

/** A category has no currency of its own: its native amounts would add different currencies up. */
export function statementMeasures(currency: string | undefined, functional: string): Measure[] {
  const native: Measure[] = currency === undefined ? [] : [{ id: "native", currency, amountHeader: `Amount (${currency})`, balanceHeader: `Balance (${currency})` }];
  if (currency === functional) return native;
  const [amount, balance] = currency === undefined ? ["Amount", "Balance"] : ["Book amount", "Book value"];
  return [...native, { id: "functional", currency: functional, amountHeader: `${amount} (${functional})`, balanceHeader: `${balance} (${functional})` }];
}
