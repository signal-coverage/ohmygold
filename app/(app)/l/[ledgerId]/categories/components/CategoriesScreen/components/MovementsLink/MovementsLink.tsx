"use client";

import { TextLink } from "@/components/TextLink";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { categoryMovementsPath } from "@/lib/ledger/routes";
import type { MovementsLinkProps } from "./types";

export function MovementsLink({ category }: MovementsLinkProps) {
  const { ledgerId } = useCurrentLedger();
  return (
    <TextLink href={categoryMovementsPath(ledgerId, category.id)} ariaLabel={`Ver movimientos de ${category.name}`}>
      Ver movimientos
    </TextLink>
  );
}
