import type { CurrentLedger, LedgerOverview } from "./types";

const ARCHIVED_REASON = "Este libro está archivado: solo se puede leer.";
const VIEWER_REASON = "Usted es lector de este libro: no puede modificarlo.";

export function toCurrentLedger(overview: LedgerOverview): CurrentLedger {
  const { ledger, role, displayCurrency, currencies } = overview;
  const isArchived = ledger.status === "ARCHIVED";
  const readOnlyReason = isArchived ? ARCHIVED_REASON : role === "VIEWER" ? VIEWER_REASON : undefined;
  return {
    ledgerId: ledger.id,
    role,
    ledger,
    displayCurrency,
    currencies,
    isArchived,
    canWrite: readOnlyReason === undefined,
    ...(readOnlyReason !== undefined && { readOnlyReason }),
  };
}

/** Why something only an owner may do is off, or undefined when it is not. `action` completes "Only an owner can". */
export function ownerOnlyReason({ readOnlyReason, role }: Pick<CurrentLedger, "readOnlyReason" | "role">, action: string): string | undefined {
  return readOnlyReason ?? (role === "OWNER" ? undefined : `Solo un propietario puede ${action}.`);
}
