"use client";

import { TextLink } from "@/components/TextLink";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";

/** What a category field says while its list is empty: where categories are made. */
export function NoCategories() {
  const { ledgerId } = useCurrentLedger();
  return (
    <>
      Todavía no hay categorías para este tipo. Créelas en <TextLink href={ledgerPath(ledgerId, "/categories")}>Ajustes → Categorías</TextLink>.
    </>
  );
}
