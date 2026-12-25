import { liveEntries } from "@/server/application/wallet/live-entries";
import type { PostedEntry } from "@/server/domain";

/** currency code -> live movements that have it. A movement counts once for each of its currencies. */
export function movementsByCurrency(entries: readonly PostedEntry[]): Map<string, number> {
  const movements = new Map<string, number>();
  for (const entry of liveEntries(entries)) {
    for (const code of new Set(entry.postings.map((p) => p.currency.code))) movements.set(code, (movements.get(code) ?? 0) + 1);
  }
  return movements;
}

/** The order currencies are listed in: FIAT before CRYPTO, the most moved first in each, ties by code. */
export function orderByUse<T extends { code: string; kind: "FIAT" | "CRYPTO" }>(currencies: readonly T[], movements: ReadonlyMap<string, number>): T[] {
  const rank = (c: T) => (c.kind === "FIAT" ? 0 : 1);
  const uses = (c: T) => movements.get(c.code) ?? 0;
  return [...currencies].sort((a, b) => rank(a) - rank(b) || uses(b) - uses(a) || a.code.localeCompare(b.code, "en"));
}
