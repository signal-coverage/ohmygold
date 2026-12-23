import { addDays, formatInstant, formatLocalDate } from "@/lib/format";
import type { Bridge } from "../BridgeReport/types";
import type { BridgeRow } from "./types";

/** On the text, like every amount. */
function negated(amount: string): string {
  return amount.startsWith("-") ? amount.slice(1) : `-${amount}`;
}

/** From the opening to the closing figure, each part with the direction it moved net worth in. */
export function bridgeRows({ from, closingAt, opening, closing, lines, complete }: Bridge, timezone: string): BridgeRow[] {
  const balance = (id: "opening" | "closing", name: string, value: string): BridgeRow => ({ id, name, value, isChange: false, isIncomplete: !complete });
  const change = (id: keyof Bridge["lines"], name: string, value: string | null): BridgeRow => ({ id, name, value, isChange: true, isIncomplete: false });
  return [
    balance("opening", `Net worth at the end of ${formatLocalDate(addDays(from, -1))}`, opening),
    change("income", "Income", lines.income),
    change("expenses", "Expenses", negated(lines.expenses)),
    change("realizedFx", "Realized FX", lines.realizedFx),
    change("equityAndOpening", "Opening balances and equity", lines.equityAndOpening),
    change("unrealizedFxChange", "Unrealized FX change", lines.unrealizedFxChange),
    ...(lines.translationDifference === undefined ? [] : [change("translationDifference", "Translation difference", lines.translationDifference)]),
    balance("closing", `Net worth at ${formatInstant(closingAt, timezone)}`, closing),
  ];
}
