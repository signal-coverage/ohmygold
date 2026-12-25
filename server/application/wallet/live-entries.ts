import type { PostedEntry } from "@/server/domain";

/** The entries of live operations: those that are not reversals and have no reversal. */
export function liveEntries(entries: readonly PostedEntry[]): PostedEntry[] {
  const reversed = new Set(entries.map((e) => e.reversesEntryId));
  return entries.filter((e) => e.kind === "POSTING" && !reversed.has(e.id));
}
