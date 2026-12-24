"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { SectionHandleContext } from "../../../HomeSection";
import { movable } from "./styles";
import type { MovableSectionProps } from "./types";

/** A section that can be moved: it gives its handle what starts the drag, and makes way for the others. */
export function MovableSection({ id, children }: MovableSectionProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({
    id,
    attributes: { roleDescription: "sección movible" },
  });
  return (
    <SectionHandleContext value={{ attach: setActivatorNodeRef, props: { ...attributes, ...listeners } }}>
      <div ref={setNodeRef} data-section={id} style={{ transform: CSS.Translate.toString(transform), transition }} className={movable({ isDragging, isTarget: isOver && !isDragging })}>
        {children}
      </div>
    </SectionHandleContext>
  );
}
