import type { ReactNode } from "react";
import { AvailableSection } from "../AvailableSection";
import { FlowsSection } from "../FlowsSection";
import { MovementsSection } from "../MovementsSection";
import { QuickEntry } from "../QuickEntry";
import type { SectionId } from "../SectionBoard";
import { SpendingSection } from "../SpendingSection";

/** What each section of the board shows. */
export const SECTIONS: Record<SectionId, ReactNode> = {
  available: <AvailableSection />,
  spending: <SpendingSection />,
  flows: <FlowsSection />,
  movements: <MovementsSection />,
  quickEntry: <QuickEntry />,
};
