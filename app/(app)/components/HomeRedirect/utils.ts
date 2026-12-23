import { ledgerPath } from "@/lib/ledger/routes";
import type { RouterOutputs } from "@/lib/trpc/client";

/** The first ledger by name, those in use before the archived ones. */
export function entryPath(ledgers: RouterOutputs["ledger"]["list"]): string {
  const [first] = [...ledgers].sort((a, b) => Number(a.status === "ARCHIVED") - Number(b.status === "ARCHIVED") || a.name.localeCompare(b.name, "en"));
  return first === undefined ? "/ledgers/new" : ledgerPath(first.id);
}
