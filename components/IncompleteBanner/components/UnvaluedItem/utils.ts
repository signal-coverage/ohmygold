import { formatInstant } from "@/lib/format";
import type { UnvaluedLine } from "../../types";

export function reasonText({ currency, at, reason }: UnvaluedLine, quotes: readonly string[], timezone: string): string {
  const pairs = quotes.map((quote) => `${currency}/${quote}`).join(" or ");
  const moment = formatInstant(at, timezone);
  return reason === "RATE_STALE" ? `the latest ${pairs} rate is too old for ${moment}.` : `there is no ${pairs} rate on or before ${moment}.`;
}
