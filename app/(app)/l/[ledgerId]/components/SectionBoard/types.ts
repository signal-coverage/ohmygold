import type { ReactNode } from "react";

export type SectionId = "available" | "spending" | "flows" | "movements" | "quickEntry";

export type ColumnId = "column-0" | "column-1" | "column-2";

/** The sections of the home, column by column and top to bottom. */
export type Layout = [SectionId[], SectionId[], SectionId[]];

export interface HomeLayout {
  layout: Layout;
  move: (active: SectionId, over: SectionId | ColumnId) => void;
  reset: () => void;
  isDefault: boolean;
}

export interface SectionBoardProps {
  /** The arrangement, column by column. */
  layout: Layout;
  /** What each section shows. */
  sections: Record<SectionId, ReactNode>;
  onMove: HomeLayout["move"];
}
