"use client";

import { useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { column } from "./styles";
import type { ColumnProps } from "./types";

/** A column of the board. It takes sections even when it holds none. */
export function Column({ id, index, sections, isDragging, children }: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <SortableContext id={id} items={sections} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} data-column={index} className={column({ isTarget: isOver, isOpen: isDragging && sections.length === 0 })}>
        {children}
      </div>
    </SortableContext>
  );
}
