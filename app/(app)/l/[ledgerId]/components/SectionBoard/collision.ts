import { KeyboardCode, closestCorners, pointerWithin, type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter, type UniqueIdentifier } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { COLUMN_IDS } from "./consts";
import type { ColumnId, Layout, SectionId } from "./types";
import { columnOf } from "./utils";

/**
 * Where a dragged section is taken to be. The sections differ greatly in height, and `closestCorners` compares all four
 * corners, so a tall one (a long list of movements) loses to any short one, even to one in another column.
 */

type Rects = Map<UniqueIdentifier, ClientRect>;

const isColumn = (id: UniqueIdentifier): boolean => COLUMN_IDS.includes(id as ColumnId);
/** Positions are measured in fractions of a pixel, and sums of them are not exact. */
const isAligned = (a: number, b: number) => Math.abs(a - b) < 1;

/**
 * The target that puts a section after that one: what follows it in its column, or else the column itself, which takes it
 * at its end. A drop on a section of another column goes before it, so after has to be said this way.
 */
function after(layout: Layout, id: UniqueIdentifier): UniqueIdentifier {
  const column = columnOf(layout, id as SectionId);
  return layout[column]![layout[column]!.indexOf(id as SectionId) + 1] ?? COLUMN_IDS[column]!;
}

/**
 * For the keyboard: every place as tall as the card in hand, so they are compared by where they start. A column that
 * holds sections is left out: its sections are the places in it.
 */
function cardRects(rects: Rects, card: ClientRect, layout: Layout): Rects {
  const places: Rects = new Map();
  for (const [id, rect] of rects) {
    if (isColumn(id) && layout[COLUMN_IDS.indexOf(id as ColumnId)]!.length > 0) continue;
    const height = Math.min(rect.height, card.height);
    const { top, left, right, width } = rect;
    places.set(id, { top, left, right, width, height, bottom: top + height });
  }
  return places;
}

/**
 * Up and down stay in the column, and leave out the place the card is at: what is said to be under it may be another, the
 * one that follows. Left and right go to the next column that way, never past it.
 */
function inReach(code: string, card: ClientRect, places: Rects): Rects {
  const lefts = [...places.values()].map((rect) => rect.left).filter((left) => !isAligned(left, card.left));
  const target =
    code === KeyboardCode.Right
      ? Math.min(...lefts.filter((left) => left > card.left))
      : code === KeyboardCode.Left
        ? Math.max(...lefts.filter((left) => left < card.left))
        : card.left;
  const isVertical = code === KeyboardCode.Up || code === KeyboardCode.Down;
  return new Map([...places].filter(([, rect]) => isAligned(rect.left, target) && !(isVertical && isAligned(rect.top, card.top))));
}

/** `sortableKeyboardCoordinates`, looking only at the places an arrow can mean. */
export function cardCoordinates(layout: Layout): KeyboardCoordinateGetter {
  return (event, args) => {
    const { collisionRect, droppableRects } = args.context;
    if (!collisionRect) return undefined;
    const places = inReach(event.code, collisionRect, cardRects(droppableRects, collisionRect, layout));
    // It would skip the place named `over`, taking it for the one the card is at.
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableRects: places, over: null } });
  };
}

/**
 * The column the pointer is in or under decides: the section it is over, else the next one down (a gap), else the end of
 * that column. The lower half of another column's last section is its end too. Columns stacked on a narrow window are told
 * apart by where each starts. Outside every column it is nowhere, so a drop there changes nothing.
 */
function underPointer(args: Parameters<CollisionDetection>[0], pointer: { x: number; y: number }, layout: Layout) {
  const { droppableRects, droppableContainers } = args;
  const rects = droppableContainers.flatMap((container) => {
    const rect = droppableRects.get(container.id);
    return rect ? [{ id: container.id, rect }] : [];
  });
  const column = rects
    .filter(({ id, rect }) => isColumn(id) && pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top)
    .sort((a, b) => b.rect.top - a.rect.top)[0];
  if (column === undefined) return [];
  // A column that scrolls holds sections outside what it shows: under its end, the pointer is on none of them.
  const over = pointer.y <= column.rect.bottom ? pointerWithin(args).find(({ id }) => !isColumn(id)) : undefined;
  if (over !== undefined) {
    const rect = droppableRects.get(over.id)!;
    const target = columnOf(layout, over.id as SectionId);
    const isEnd =
      target !== columnOf(layout, args.active.id as SectionId) && layout[target]!.at(-1) === over.id && pointer.y > rect.top + rect.height / 2;
    return isEnd ? [{ id: after(layout, over.id) }] : [over];
  }
  const next = rects
    .filter(({ id, rect }) => !isColumn(id) && COLUMN_IDS[columnOf(layout, id as SectionId)] === column.id && rect.top > pointer.y && rect.top < column.rect.bottom)
    .sort((a, b) => a.rect.top - b.rect.top)[0];
  return [{ id: (next ?? column).id }];
}

/**
 * Whether that section is in a column below the one `active` came from, as on a narrow window. Going before it there may
 * be staying where it was, so a section moved down lands after what it reaches.
 */
function isStackedBelow(rects: Rects, layout: Layout, active: UniqueIdentifier, id: UniqueIdentifier): boolean {
  const topOf = (section: UniqueIdentifier) => rects.get(COLUMN_IDS[columnOf(layout, section as SectionId)]!)!.top;
  return !isColumn(id) && topOf(id) > topOf(active) + 1;
}

function underCard(args: Parameters<CollisionDetection>[0], layout: Layout) {
  const { active, collisionRect, droppableRects } = args;
  const found = closestCorners({ ...args, droppableRects: cardRects(droppableRects, collisionRect, layout) });
  const reached = found[0];
  if (reached === undefined || !isStackedBelow(droppableRects, layout, active.id, reached.id)) return found;
  return [{ id: after(layout, reached.id) }];
}

export function boardCollision(layout: Layout): CollisionDetection {
  return (args) => (args.pointerCoordinates ? underPointer(args, args.pointerCoordinates, layout) : underCard(args, layout));
}
