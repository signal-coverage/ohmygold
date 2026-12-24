/** The path of a ledger's section; the ledger's dashboard without one. */
export function ledgerPath(ledgerId: string, section = ""): string {
  return `/l/${ledgerId}${section}`;
}

/** The same section in another ledger. From a page outside any ledger, its dashboard. */
export function switchLedgerPath(pathname: string, ledgerId: string): string {
  const match = /^\/l\/[^/]+(\/.*)?$/.exec(pathname);
  return ledgerPath(ledgerId, match?.[1] ?? "");
}

/** Whether `href` is the page being read, or contains it. A ledger's dashboard contains every page, so it must match exactly. */
export function isCurrentPath(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  const isDashboard = /^\/l\/[^/]+$/.test(href);
  return !isDashboard && pathname.startsWith(`${href}/`);
}

/** Movimientos showing only the movements of a category. */
export function categoryMovementsPath(ledgerId: string, categoryId: string): string {
  return `${ledgerPath(ledgerId, "/journal")}?${new URLSearchParams({ category: categoryId })}`;
}

/** The rates page with its form open for a pair. `at` is the instant the rate is needed for. */
export function addRatePath(ledgerId: string, { base, quote, at }: { base: string; quote: string; at?: string }): string {
  const query = new URLSearchParams({ base, quote, ...(at !== undefined && { at }) });
  return `${ledgerPath(ledgerId, "/rates")}?${query}`;
}
