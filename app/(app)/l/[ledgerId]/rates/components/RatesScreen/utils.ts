import { formatDecimal, formatInstant } from "@/lib/format";
import type { Rate, RateStart } from "./types";

/** "1 USD = 1,250.5 ARS": which way it goes cannot be misread. */
export function rateText({ base, quote, rate }: Pick<Rate, "base" | "quote" | "rate">): string {
  return `1 ${base} = ${formatDecimal(rate, { scale: 0 })} ${quote}`;
}

/** Tells a rate from any other of the ledger. */
export function rateLabel(rate: Rate, timezone: string): string {
  return `${rateText(rate)}, ${rate.source}, ${formatInstant(rate.effectiveAt, timezone)}`;
}

export function newestFirst(rates: readonly Rate[]): Rate[] {
  return [...rates].sort((a, b) => Date.parse(b.effectiveAt) - Date.parse(a.effectiveAt) || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** The ids of the rates another one corrects. */
export function supersededIds(rates: readonly Rate[]): ReadonlySet<string> {
  return new Set(rates.flatMap((rate) => rate.supersedesId ?? []));
}

/** The rate a link asks for (`addRatePath`), or undefined when it asks for none. Whatever makes no sense is left out. */
export function linkedStart(query: Pick<URLSearchParams, "get">, currencies: readonly { code: string }[]): RateStart | undefined {
  const known = (code: string | null) => currencies.find((c) => c.code === code)?.code;
  if (query.get("base") === null && query.get("quote") === null) return undefined;
  const [base, quote, at] = [known(query.get("base")), known(query.get("quote")), Date.parse(query.get("at") ?? "")];
  return { ...(base !== undefined && { base }), ...(quote !== undefined && { quote }), ...(!Number.isNaN(at) && { at: new Date(at).toISOString() }) };
}
