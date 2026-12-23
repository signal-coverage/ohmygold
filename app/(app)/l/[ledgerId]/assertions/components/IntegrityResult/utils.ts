import type { Scaled } from "@/lib/forms/checker";
import { formatDecimal, formatInstant } from "@/lib/format";
import type { IntegrityCheck } from "./types";

type Finding = IntegrityCheck["findings"][number];

const MISMATCH = /^Declared (-?[0-9.]+) but derived (-?[0-9.]+) as of (\S+)$/;

/** A finding in words. The API writes the figures of a mismatch only in its message, so they are read from there. */
export function findingText({ code, message }: Finding, { code: currency, scale }: Scaled, timezone: string): string {
  const [, declared, derived, at] = (code === "ASSERTION_MISMATCH" && MISMATCH.exec(message)) || [];
  if (declared === undefined || derived === undefined || at === undefined) return message;
  const amount = (value: string) => `${formatDecimal(value, { scale })} ${currency}`;
  return `You declared ${amount(declared)} on ${formatInstant(at, timezone)}, but the books say ${amount(derived)}.`;
}

export function elsewhereText(count: number): string {
  return count === 1 ? "1 more problem was found elsewhere in the ledger." : `${count} more problems were found elsewhere in the ledger.`;
}
