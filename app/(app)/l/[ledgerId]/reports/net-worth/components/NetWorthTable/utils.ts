import { rateText } from "@/lib/format";
import type { NetWorthReport } from "./types";

/** The rate a line was valued with. A derived one is the inverse of the rate in the list. */
export function rateUsed({ currency, rate, rateOrigin }: NetWorthReport["lines"][number], displayCurrency: string): string {
  if (currency === displayCurrency) return "Misma moneda";
  if (rate === undefined) return "Ninguno";
  return `${rateText({ base: currency, quote: displayCurrency, rate })}${rateOrigin === "DERIVED" ? " (inverse)" : ""}`;
}
