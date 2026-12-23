"use client";

import { Badge } from "@/components/ui/Badge";
import { formatInstant } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { typeLabel } from "@/lib/operations/labels";
import { RelatedEntry } from "./components/RelatedEntry";
import { useNow } from "./hooks";
import { BADGES, DESCRIPTION, DETAILS, ENTRY } from "./styles";
import type { JournalEntryProps } from "./types";
import { anchorOf } from "./utils";

/** What an operation is, when it happened and how it relates to others. */
export function JournalEntry({ item, reversal, isLoaded }: JournalEntryProps) {
  const { ledger } = useCurrentLedger();
  const now = useNow();
  return (
    <div id={anchorOf(item.operationId)} tabIndex={-1} className={ENTRY}>
      <span className={DESCRIPTION}>{item.description}</span>
      <span className={DETAILS}>{`${typeLabel(item.type)}, ${formatInstant(item.effectiveAt, ledger.timezone)}`}</span>
      <span className={BADGES}>
        {reversal !== undefined && <Badge tone="warning">Reversed</Badge>}
        {Date.parse(item.effectiveAt) > now && <Badge tone="info">Future</Badge>}
        {reversal !== undefined && isLoaded(reversal.operationId) && <RelatedEntry operationId={reversal.operationId}>See its reversal</RelatedEntry>}
        {item.reversesOperationId !== undefined &&
          (isLoaded(item.reversesOperationId) ? <RelatedEntry operationId={item.reversesOperationId}>See the operation it reverses</RelatedEntry> : "Reverses an earlier operation")}
        {item.supersedesOperationId !== undefined &&
          (isLoaded(item.supersedesOperationId) ? <RelatedEntry operationId={item.supersedesOperationId}>See the operation it corrects</RelatedEntry> : "Corrects an earlier operation")}
      </span>
    </div>
  );
}
