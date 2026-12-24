import type { ReactNode } from "react";
import type { ColumnId, SectionId } from "../../types";

export interface ColumnProps {
  id: ColumnId;
  index: number;
  sections: SectionId[];
  /** Whether a section is being moved, so an empty column shows that it takes it. */
  isDragging: boolean;
  children: ReactNode;
}
