import { vi } from "vitest";

/**
 * jsdom lays nothing out, and a drag is all geometry. This gives the board the one it has in a browser: three columns
 * side by side, or one below another on a narrow window, with sections of very different heights.
 */
const GAP = 24;
const EMPTY_COLUMN = 96;
const PREVIEW = 56;
/** On a wide window a column keeps its cards clear of its edges, which would clip their rings and shadows. */
const INSET = 8;
const USUAL: Record<string, number> = { available: 300, spending: 400, flows: 250, movements: 900, quickEntry: 1000 };
const WIDE = [
  { left: 0, width: 352 },
  { left: 376, width: 600 },
  { left: 1000, width: 352 },
];

let viewport: "wide" | "narrow" = "wide";
let HEIGHTS = USUAL;
/** The height of the columns of a wide window too short for what they hold: they scroll. */
let BOARD: number | undefined;

const sectionsOf = (column: Element) => [...column.querySelectorAll<HTMLElement>(":scope > [data-section]")];
const heightOf = (column: Element) => {
  const sections = sectionsOf(column);
  return Math.max(EMPTY_COLUMN, sections.reduce((sum, section) => sum + HEIGHTS[section.dataset.section!]!, 0) + GAP * Math.max(sections.length - 1, 0));
};
const rect = (left: number, top: number, width: number, height: number) => DOMRect.fromRect({ x: left, y: top, width, height });

function columnRect(column: Element): DOMRect {
  const index = Number((column as HTMLElement).dataset.column);
  // Side by side the columns are all as tall as the board.
  if (viewport === "wide") return rect(WIDE[index]!.left, 0, WIDE[index]!.width, BOARD ?? Math.max(...[...column.parentElement!.querySelectorAll("[data-column]")].map(heightOf)));
  const above = [...column.parentElement!.querySelectorAll("[data-column]")].slice(0, index);
  return rect(
    0,
    above.reduce((sum, other) => sum + heightOf(other) + GAP, 0),
    600,
    heightOf(column),
  );
}

/** Where the element would be, ignoring any transform on it, as the drag and drop measures it. */
export function rectOf(element: Element): DOMRect {
  const { dataset } = element as HTMLElement;
  if (dataset.column !== undefined) return columnRect(element);
  if (dataset.section !== undefined) {
    const column = element.closest("[data-column]")!;
    const above = sectionsOf(column).slice(0, sectionsOf(column).indexOf(element as HTMLElement));
    const { left, top, width } = columnRect(column);
    const inset = viewport === "wide" ? INSET : 0;
    return rect(left + inset, top + above.reduce((sum, section) => sum + HEIGHTS[section.dataset.section!]! + GAP, 0), width - 2 * inset, HEIGHTS[dataset.section]!);
  }
  // The card that follows the pointer starts where the section was picked up, as wide as it and much shorter.
  if (dataset.preview !== undefined) {
    const { left, top, width } = element.parentElement!.style;
    return rect(parseFloat(left), parseFloat(top), parseFloat(width), PREVIEW);
  }
  return rect(0, 0, 0, 0);
}

export function stubViewport(next: typeof viewport, heights: Partial<typeof USUAL> = {}, board?: number): void {
  viewport = next;
  BOARD = board;
  HEIGHTS = { ...USUAL, ...(heights as typeof USUAL) };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rectOf(this);
  });
}
