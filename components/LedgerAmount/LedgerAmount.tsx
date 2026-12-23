"use client";

import { AmountText } from "@/components/AmountText";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import type { LedgerAmountProps } from "./types";
import { scaleOf } from "./utils";

/** An amount in one of the ledger's currencies, with that currency's decimals. */
export function LedgerAmount({ value, currency, signDisplay, isCurrencyHidden = false }: LedgerAmountProps) {
  const { currencies } = useCurrentLedger();
  return <AmountText value={value} scale={scaleOf(currencies, currency)} currency={isCurrencyHidden ? undefined : currency} signDisplay={signDisplay} />;
}
