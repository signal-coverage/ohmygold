import type { SelectOption } from "@/components/ui/Select";
import type { RouterOutputs } from "@/lib/trpc/client";

export function toOptions(ledgers: RouterOutputs["ledger"]["list"]): SelectOption[] {
  return ledgers.map((ledger) => ({ value: ledger.id, label: ledger.status === "ARCHIVED" ? `${ledger.name} (archivado)` : ledger.name }));
}
