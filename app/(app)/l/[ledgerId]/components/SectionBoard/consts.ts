import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from "@dnd-kit/core";
import type { ColumnId, Layout, SectionId } from "./types";

export const DEFAULT_LAYOUT: Layout = [["available", "spending", "flows"], ["movements"], ["quickEntry"]];

export const COLUMN_IDS: readonly ColumnId[] = ["column-0", "column-1", "column-2"];

/** How each section is called while it is moved: the same as its heading. */
export const SECTION_NAMES: Record<SectionId, string> = {
  available: "Disponible",
  spending: "Gasto por categoría",
  flows: "Este mes",
  movements: "Movimientos",
  quickEntry: "Nuevo movimiento",
};

export const SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable:
    "Para mover la sección, presione la barra espaciadora o Enter. Muévala con las flechas y vuelva a presionar la barra espaciadora o Enter para soltarla. Con Escape se cancela.",
};

const sectionName = (id: UniqueIdentifier) => SECTION_NAMES[id as SectionId];

function placeName(id: UniqueIdentifier): string {
  const column = COLUMN_IDS.indexOf(id as ColumnId);
  return column === -1 ? `la sección ${sectionName(id)}` : `la columna ${column + 1}`;
}

export const ANNOUNCEMENTS: Announcements = {
  onDragStart: ({ active }) => `Tomó la sección ${sectionName(active.id)}.`,
  onDragOver: ({ active, over }) => {
    if (over === null) return `La sección ${sectionName(active.id)} no está sobre ningún lugar.`;
    // Said as soon as it is picked up, over itself, which replaces what `onDragStart` said before it could be heard.
    if (over.id === active.id) return `La sección ${sectionName(active.id)} está tomada, en su lugar.`;
    return `La sección ${sectionName(active.id)} está sobre ${placeName(over.id)}.`;
  },
  onDragEnd: ({ active, over }) =>
    over === null || over.id === active.id
      ? `Soltó la sección ${sectionName(active.id)} donde estaba.`
      : `Soltó la sección ${sectionName(active.id)} sobre ${placeName(over.id)}.`,
  onDragCancel: ({ active }) => `Canceló el movimiento. La sección ${sectionName(active.id)} quedó donde estaba.`,
};

/** The pointer travels this far before a press on the handle becomes a drag. */
export const DRAG_DISTANCE = 8;
