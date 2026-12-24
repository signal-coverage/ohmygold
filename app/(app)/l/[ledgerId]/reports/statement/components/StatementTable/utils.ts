import type { Measure, Statement, StatementRow } from "./types";

export function statementRows({ opening, lines }: Statement): StatementRow[] {
  return [
    { key: "opening", balance: opening },
    // One entry can move the same account twice, as an expense with two lines on one category does.
    ...lines.map((line, index) => ({ key: `${line.entryId}-${index}`, line, balance: { native: line.runningNative, functional: line.runningFunctional } })),
  ];
}

/** An income or expense account has no currency of its own: its native amounts would add different currencies up. */
export function statementMeasures(currency: string | undefined, functional: string): Measure[] {
  const native: Measure[] = currency === undefined ? [] : [{ id: "native", currency, amountHeader: `Importe (${currency})`, balanceHeader: `Saldo (${currency})` }];
  if (currency === functional) return native;
  const [amount, balance] = currency === undefined ? ["Importe", "Saldo"] : ["Importe contable", "Valor contable"];
  return [...native, { id: "functional", currency: functional, amountHeader: `${amount} (${functional})`, balanceHeader: `${balance} (${functional})` }];
}
