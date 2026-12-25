"use client";

import { scaleOf } from "@/components/LedgerAmount";
import { moneyText, type FormatDecimalOptions } from "@/lib/format";
import { useCurrentLedger } from "@/lib/ledger/currentLedger";
import { trpc } from "@/lib/trpc/client";

// Much of the app changes what the home shows (accounts, imports, the period lock), so it reads again when it is opened.
const ON_OPEN = { refetchOnMount: "always" } as const;

/** The home's figures. Every section that shows one asks for itself; they share the answer. */
export function useWalletOverview() {
  const { ledgerId } = useCurrentLedger();
  return trpc.wallet.overview.useQuery({ ledgerId }, ON_OPEN);
}

export function useWalletMovements() {
  const { ledgerId } = useCurrentLedger();
  return trpc.wallet.movements.useQuery({ ledgerId }, ON_OPEN);
}

/** Writes an amount of one of the ledger's currencies, with that currency's decimals. */
export function useMoneyText(): (value: string, currency: string, signDisplay?: FormatDecimalOptions["signDisplay"]) => string {
  const { currencies } = useCurrentLedger();
  return (value, currency, signDisplay) => moneyText(value, { currency, scale: scaleOf(currencies, currency), signDisplay });
}
