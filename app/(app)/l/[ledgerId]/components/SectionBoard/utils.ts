import { COLUMN_IDS, DEFAULT_LAYOUT, SECTION_NAMES } from "./consts";
import type { ColumnId, Layout, SectionId } from "./types";

export const storageKey = (userId: string): string => `ohmygold.home-layout.v1:${userId}`;

const isSection = (id: unknown): id is SectionId => typeof id === "string" && Object.hasOwn(SECTION_NAMES, id);

const isArrangement = (value: unknown): value is [unknown[], unknown[], unknown[]] => Array.isArray(value) && value.length === COLUMN_IDS.length && value.every(Array.isArray);

function parsed(stored: string | null): unknown {
  try {
    return JSON.parse(stored ?? "null");
  } catch {
    return null;
  }
}

/** What was stored, made whole: each section exactly once, whatever an older or a damaged value says. */
export function parseLayout(stored: string | null): Layout {
  const value = parsed(stored);
  if (!isArrangement(value)) return DEFAULT_LAYOUT;
  const seen = new Set<SectionId>();
  const layout = value.map((ids) =>
    ids.filter((id): id is SectionId => {
      if (!isSection(id) || seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  ) as Layout;
  DEFAULT_LAYOUT.forEach((ids, column) => layout[column]!.push(...ids.filter((id) => !seen.has(id))));
  return layout;
}

/** Where `over` points: a column itself, or the column that holds that section. */
export const columnOf = (layout: Layout, id: SectionId | ColumnId): number => (isSection(id) ? layout.findIndex((ids) => ids.includes(id)) : COLUMN_IDS.indexOf(id));

/**
 * The arrangement after `active` is dropped on `over`: it takes that section's place, or goes to the end of that column.
 */
export function moveSection(layout: Layout, active: SectionId, over: SectionId | ColumnId): Layout {
  if (active === over) return layout;
  const next = layout.map((ids) => [...ids]) as Layout;
  const from = columnOf(layout, active);
  const to = columnOf(layout, over);
  next[from]!.splice(next[from]!.indexOf(active), 1);
  const place = isSection(over) ? layout[to]!.indexOf(over) : next[to]!.length;
  next[to]!.splice(place, 0, active);
  return next;
}
