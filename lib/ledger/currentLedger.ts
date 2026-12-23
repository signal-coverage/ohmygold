"use client";

import { useParams } from "next/navigation";
import { createContext, useContext } from "react";
import type { CurrentLedger } from "./types";

export const CurrentLedgerContext = createContext<CurrentLedger | null>(null);

/** The ledger of the URL, loaded. Only below `/l/[ledgerId]`, whose layout renders the `LedgerBoundary` that loads it. */
export function useCurrentLedger(): CurrentLedger {
  const current = useContext(CurrentLedgerContext);
  if (current === null) throw new Error("useCurrentLedger needs a LedgerBoundary above it");
  return current;
}

/** The ledger id in the URL, or undefined outside a ledger. Says nothing about whether it exists. */
export function useLedgerIdParam(): string | undefined {
  const { ledgerId } = useParams<{ ledgerId?: string }>();
  return ledgerId;
}
