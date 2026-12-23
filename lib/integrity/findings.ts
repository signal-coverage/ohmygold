import { formatDecimal, formatInstant } from "@/lib/format";
import type { Scaled } from "@/lib/forms/checker";
import type { RouterOutputs } from "@/lib/trpc/client";

export type IntegrityCheck = RouterOutputs["audit"]["integrityCheck"];
export type Finding = IntegrityCheck["findings"][number];

const MISMATCH = /^Declared (-?[0-9.]+) but derived (-?[0-9.]+) as of (\S+)$/;

/** What each code means. */
export const FINDING_LABELS: Readonly<Record<Finding["code"], string>> = {
  ENTRY_NOT_BALANCED: "An entry does not balance",
  CURRENCY_NOT_NETTED: "An entry does not balance in one currency",
  RATE_MISMATCH: "An amount does not match its rate",
  ACCOUNT_CURRENCY_MISMATCH: "An amount is not in its account's currency",
  CROSS_LEDGER_REFERENCE: "Something belongs to another ledger",
  REVERSAL_NOT_MIRROR: "A reversal is not the exact opposite of its original",
  SEQ_GAP: "An entry is missing from the sequence",
  CLOSED_ACCOUNT_NONZERO: "A closed account has a balance",
  ASSERTION_MISMATCH: "Declared balance does not match",
  CURRENCY_INVARIANT: "An empty account still has value",
  LOT_BALANCE_MISMATCH: "The lots do not match the balance",
  LOT_CONSUMPTION_MISMATCH: "The lots do not match what was used",
  AUDIT_CHAIN_BROKEN: "The audit trail does not verify",
  NET_WORTH_BRIDGE_MISMATCH: "Net worth does not match its parts",
};

/** A finding in words. The API writes the figures of a mismatch only in its message, so they are read from there. */
export function findingText({ code, message }: Pick<Finding, "code" | "message">, currency: Scaled | undefined, timezone: string): string {
  const [, declared, derived, at] = (code === "ASSERTION_MISMATCH" && MISMATCH.exec(message)) || [];
  if (currency === undefined || declared === undefined || derived === undefined || at === undefined) return message;
  const amount = (value: string) => `${formatDecimal(value, { scale: currency.scale })} ${currency.code}`;
  return `You declared ${amount(declared)} on ${formatInstant(at, timezone)}, but the books say ${amount(derived)}.`;
}
