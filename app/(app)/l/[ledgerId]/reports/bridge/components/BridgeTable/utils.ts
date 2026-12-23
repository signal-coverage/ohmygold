import { addDays, formatInstant, formatLocalDate } from "@/lib/format";
import type { Bridge } from "../BridgeReport/types";
import type { BridgeRow } from "./types";

/** On the text, like every amount. */
function negated(amount: string): string {
  return amount.startsWith("-") ? amount.slice(1) : `-${amount}`;
}

/** From the opening to the closing figure, each part with the direction it moved net worth in. */
export function bridgeRows({ from, closingAt, opening, closing, lines, complete }: Bridge): BridgeRow[] {
  const balance = (id: "opening" | "closing", name: string, value: string): BridgeRow => ({ id, name, value, isChange: false, isIncomplete: !complete });
  const change = (id: keyof Bridge["lines"], name: string, value: string | null): BridgeRow => ({ id, name, value, isChange: true, isIncomplete: false });
  /** The API leaves out what it could not value and still sends the sum of the rest. */
  const flow = (id: keyof Bridge["lines"], name: string, value: string): BridgeRow => ({ ...change(id, name, value), isIncomplete: !complete });
  return [
    balance("opening", `Patrimonio neto al final del ${formatLocalDate(addDays(from, -1))}`, opening),
    flow("income", "Ingresos", lines.income),
    flow("expenses", "Gastos", negated(lines.expenses)),
    flow("realizedFx", "Diferencia de cambio realizada", lines.realizedFx),
    flow("equityAndOpening", "Saldos iniciales y capital", lines.equityAndOpening),
    change("unrealizedFxChange", "Variación por diferencia de cambio no realizada", lines.unrealizedFxChange),
    ...(lines.translationDifference === undefined ? [] : [change("translationDifference", "Diferencia de conversión", lines.translationDifference)]),
    balance("closing", `Patrimonio neto al ${formatInstant(closingAt)}`, closing),
  ];
}
