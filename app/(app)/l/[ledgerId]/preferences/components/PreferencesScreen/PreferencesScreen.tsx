"use client";

import { LinkHub } from "@/components/LinkHub";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { ledgerPath } from "@/lib/ledger/routes";
import { SECTIONS } from "./consts";

export function PreferencesScreen() {
  const { ledgerId } = useCurrentLedger();
  return <LinkHub title="Ajustes" links={SECTIONS.map(({ label, section }) => ({ label, href: ledgerPath(ledgerId, section) }))} />;
}
