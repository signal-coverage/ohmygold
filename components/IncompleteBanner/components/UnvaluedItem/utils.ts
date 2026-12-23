import { formatInstant } from "@/lib/format";
import type { UnvaluedLine } from "../../types";

export function reasonText({ currency, at, reason }: UnvaluedLine, quotes: readonly string[]): string {
  const pairs = quotes.map((quote) => `${currency}/${quote}`).join(" o ");
  const moment = formatInstant(at);
  return reason === "RATE_STALE" ? `el último tipo de cambio ${pairs} es demasiado antiguo para el ${moment}.` : `no hay un tipo de cambio ${pairs} al ${moment} o antes.`;
}
