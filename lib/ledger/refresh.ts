"use client";

import { trpc } from "@/lib/trpc/client";

/**
 * Marks everything read from the books as out of date, after a write that moves them. Pages on screen load it again.
 * That includes the ledger overview, which lists the currencies ordered by use.
 */
export function useRefreshBooks(): () => void {
  const utils = trpc.useUtils();
  return () => {
    for (const books of [utils.ledger.overview, utils.account, utils.operation, utils.report, utils.audit, utils.wallet, utils.category]) void books.invalidate();
  };
}

/**
 * Reads the ledger itself again, after a write to its settings, along with the reports. Resolves once the page on screen
 * has the new settings.
 */
export function useRefreshLedger(): () => Promise<void> {
  const utils = trpc.useUtils();
  return async () => {
    void utils.report.invalidate();
    await utils.ledger.invalidate();
  };
}
