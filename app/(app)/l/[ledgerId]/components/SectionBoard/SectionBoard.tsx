"use client";

import { DndContext, DragOverlay, type DragEndEvent } from "@dnd-kit/core";
import { useId, useState } from "react";
import { boardCollision } from "./collision";
import { Column } from "./components/Column";
import { DragPreview } from "./components/DragPreview";
import { MovableSection } from "./components/MovableSection";
import { ANNOUNCEMENTS, COLUMN_IDS, SCREEN_READER_INSTRUCTIONS } from "./consts";
import { useDragSensors } from "./hooks";
import { BOARD } from "./styles";
import type { ColumnId, SectionBoardProps, SectionId } from "./types";

/** The home's sections in three columns, moved by their handles with the pointer or the keyboard. */
export function SectionBoard({ layout, sections, onMove }: SectionBoardProps) {
  // Named by React so the server and the browser agree, and two copies of a page kept alive do not.
  const boardId = useId();
  const sensors = useDragSensors(layout);
  const [dragged, setDragged] = useState<SectionId>();

  function drop({ active, over }: DragEndEvent) {
    setDragged(undefined);
    if (over !== null) onMove(active.id as SectionId, over.id as SectionId | ColumnId);
  }

  return (
    <DndContext
      id={boardId}
      sensors={sensors}
      collisionDetection={boardCollision(layout)}
      accessibility={{ announcements: ANNOUNCEMENTS, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
      onDragStart={({ active }) => setDragged(active.id as SectionId)}
      onDragEnd={drop}
      onDragCancel={() => setDragged(undefined)}
    >
      <div className={BOARD}>
        {COLUMN_IDS.map((id, index) => (
          <Column key={id} id={id} index={index} sections={layout[index]!} isDragging={dragged !== undefined}>
            {layout[index]!.map((section) => (
              <MovableSection key={section} id={section}>
                {sections[section]}
              </MovableSection>
            ))}
          </Column>
        ))}
      </div>
      {/* No animation back: the section may have landed in another column by then. */}
      <DragOverlay dropAnimation={null}>{dragged !== undefined && <DragPreview section={dragged} />}</DragOverlay>
    </DndContext>
  );
}
