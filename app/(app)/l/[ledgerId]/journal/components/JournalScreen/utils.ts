import { UNCATEGORIZED } from "@/server/application/categories/consts";
import type { JournalItem } from "./types";

/** Without the keys that have no value, so equal filters share one cache entry. */
export function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** What a movement is called: its note, or else its category. */
export function titleOf({ description, category }: JournalItem): string {
  return description || (category?.name ?? UNCATEGORIZED);
}

/** The reversal of each reversed operation, by the id of the operation. */
export function reversalsIn(items: readonly JournalItem[]): ReadonlyMap<string, JournalItem> {
  return new Map(items.flatMap((item) => (item.reversesOperationId === undefined ? [] : [[item.reversesOperationId, item] as const])));
}
