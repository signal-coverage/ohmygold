import { formatDecimal, formatInstant, type DecimalSeparator } from "@/lib/format";
import type { Scaled } from "@/lib/forms/checker";
import type { RouterOutputs } from "@/lib/trpc/client";

export type IntegrityCheck = RouterOutputs["audit"]["integrityCheck"];
export type Finding = IntegrityCheck["findings"][number];

const MISMATCH = /^Se declaró (-?[0-9.]+) y la contabilidad da (-?[0-9.]+) al (\S+)$/;

/** What each code means. */
export const FINDING_LABELS: Readonly<Record<Finding["code"], string>> = {
  ENTRY_NOT_BALANCED: "Un asiento no cuadra",
  CURRENCY_NOT_NETTED: "Un asiento no cuadra en una moneda",
  RATE_MISMATCH: "Un importe no coincide con su tipo de cambio",
  ACCOUNT_CURRENCY_MISMATCH: "Un importe no está en la moneda de su cuenta",
  CROSS_LEDGER_REFERENCE: "Algo pertenece a otro libro",
  REVERSAL_NOT_MIRROR: "Una anulación no es exactamente lo contrario de su original",
  SEQ_GAP: "Falta un asiento en la secuencia",
  CLOSED_ACCOUNT_NONZERO: "Una cuenta cerrada tiene saldo",
  ASSERTION_MISMATCH: "El saldo declarado no coincide",
  CURRENCY_INVARIANT: "Una cuenta vacía todavía tiene valor",
  LOT_BALANCE_MISMATCH: "Los lotes no coinciden con el saldo",
  LOT_CONSUMPTION_MISMATCH: "Los lotes no coinciden con lo consumido",
  AUDIT_CHAIN_BROKEN: "El registro de auditoría no se verifica",
  NET_WORTH_BRIDGE_MISMATCH: "El patrimonio neto no coincide con sus partes",
};

/** A finding in words. The API writes the figures of a mismatch only in its message, as plain decimals, so they are read from there. */
export function findingText({ code, message }: Pick<Finding, "code" | "message">, currency: Scaled | undefined, decimalSeparator?: DecimalSeparator): string {
  const [, declared, derived, at] = (code === "ASSERTION_MISMATCH" && MISMATCH.exec(message)) || [];
  if (declared === undefined || derived === undefined || at === undefined) return message;
  const amount = (value: string) => {
    const figure = formatDecimal(value, { scale: currency?.scale ?? 0, decimalSeparator });
    return currency === undefined ? figure : `${figure} ${currency.code}`;
  };
  return `Usted declaró ${amount(declared)} el ${formatInstant(at)}, pero la contabilidad indica ${amount(derived)}.`;
}
