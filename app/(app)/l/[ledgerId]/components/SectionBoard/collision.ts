import { KeyboardCode, closestCorners, pointerWithin, type ClientRect, type CollisionDetection, type KeyboardCoordinateGetter, type UniqueIdentifier } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { COLUMN_IDS } from "./consts";
import type { ColumnId, Layout } from "./types";

/**
 * Where a dragged section is taken to be. The sections differ greatly in height, and `closestCorners` compares all four
 * corners, so a tall one (a long list of movements) loses to any short one, even to one in another column.
 */

type Rects = Map<UniqueIdentifier, ClientRect>;

const isColumn = (id: UniqueIdentifier): boolean => COLUMN_IDS.includes(id as ColumnId);
/** Positions are measured in fractions of a pixel, and sums of them are not exact. */
const isAligned = (a: number, b: number) => Math.abs(a - b) < 1;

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

/** Up and down stay in the column. Left and right go to the next one that way, never past it. */
function inReach(code: string, card: ClientRect, places: Rects): Rects {
  const lefts = [...places.values()].map((rect) => rect.left).filter((left) => !isAligned(left, card.left));
  const target =
    code === KeyboardCode.Right
      ? Math.min(...lefts.filter((left) => left > card.left))
      : code === KeyboardCode.Left
        ? Math.max(...lefts.filter((left) => left < card.left))
        : card.left;
  return new Map([...places].filter(([, rect]) => isAligned(rect.left, target)));
}

/** `sortableKeyboardCoordinates`, looking only at the places an arrow can mean. */
export function cardCoordinates(layout: Layout): KeyboardCoordinateGetter {
  return (event, args) => {
    const { collisionRect, droppableRects } = args.context;
    if (!collisionRect) return undefined;
    const places = inReach(event.code, collisionRect, cardRects(droppableRects, collisionRect, layout));
    return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableRects: places } });
  };
}

/**
 * The column the pointer is in or under decides: the section it is over, else the next one down (a gap), else the end of
 * that column. Columns stacked on a narrow window are told apart by where each starts. Outside every column it is nowhere,
 * so a drop there changes nothing.
 */
function underPointer(args: Parameters<CollisionDetection>[0], pointer: { x: number; y: number }) {
  const { droppableRects, droppableContainers } = args;
  const rects = droppableContainers.flatMap((container) => {
    const rect = droppableRects.get(container.id);
    return rect ? [{ id: container.id, rect }] : [];
  });
  const column = rects
    .filter(({ id, rect }) => isColumn(id) && pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top)
    .sort((a, b) => b.rect.top - a.rect.top)[0];
  if (column === undefined) return [];
  const over = pointerWithin(args).find(({ id }) => !isColumn(id));
  if (over !== undefined) return [over];
  const next = rects
    .filter(({ id, rect }) => !isColumn(id) && isAligned(rect.left, column.rect.left) && rect.top > pointer.y && rect.top < column.rect.bottom)
    .sort((a, b) => a.rect.top - b.rect.top)[0];
  return [{ id: (next ?? column).id }];
}

export function boardCollision(layout: Layout): CollisionDetection {
  return (args) => {
    if (args.pointerCoordinates) return underPointer(args, args.pointerCoordinates);
    return closestCorners({ ...args, droppableRects: cardRects(args.droppableRects, args.collisionRect, layout) });
  };
}
