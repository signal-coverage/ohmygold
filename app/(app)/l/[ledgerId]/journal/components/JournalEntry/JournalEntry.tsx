"use client";

import { CategoryIcon } from "@/components/CategoryIcon";
import { Badge } from "@/components/ui/Badge";
import { conversionRateText, formatInstant } from "@/lib/format";
import { typeLabel } from "@/lib/operations/labels";
import { titleOf } from "../JournalScreen/utils";
import { RelatedEntry } from "./components/RelatedEntry";
import { useNow } from "./hooks";
import { BADGES, DESCRIPTION, DETAILS, ENTRY, WHAT } from "./styles";
import type { JournalEntryProps } from "./types";
import { anchorOf } from "./utils";

/** What an operation is, when it happened and how it relates to others. */
export function JournalEntry({ item, reversal, isLoaded }: JournalEntryProps) {
  const now = useNow();
  const { category } = item;
  const title = titleOf(item);
  const rate = item.conversion && conversionRateText(item.conversion.from, item.conversion.to);
  return (
    <div id={anchorOf(item.operationId)} tabIndex={-1} className={ENTRY}>
      {category !== undefined && <CategoryIcon icon={category.icon} colour={category.colour} />}
      <div className={WHAT}>
        <span className={DESCRIPTION}>{title}</span>
        {category !== undefined && category.name !== title && <span className={DETAILS}>{category.name}</span>}
        <span className={DETAILS}>{`${typeLabel(item.type)}, ${formatInstant(item.effectiveAt)}`}</span>
        {rate !== undefined && <span className={DETAILS}>{rate}</span>}
        <span className={BADGES}>
          {reversal !== undefined && <Badge tone="warning">Anulada</Badge>}
          {Date.parse(item.effectiveAt) > now && <Badge tone="info">Futura</Badge>}
          {reversal !== undefined && isLoaded(reversal.operationId) && <RelatedEntry operationId={reversal.operationId}>Ver su anulación</RelatedEntry>}
          {item.reversesOperationId !== undefined &&
            (isLoaded(item.reversesOperationId) ? <RelatedEntry operationId={item.reversesOperationId}>Ver la operación que anula</RelatedEntry> : "Anula una operación anterior")}
          {item.supersedesOperationId !== undefined &&
            (isLoaded(item.supersedesOperationId) ? <RelatedEntry operationId={item.supersedesOperationId}>Ver la operación que corrige</RelatedEntry> : "Corrige una operación anterior")}
        </span>
      </div>
    </div>
  );
}
