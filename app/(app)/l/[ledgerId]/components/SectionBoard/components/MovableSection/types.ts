import type { ReactNode } from "react";
import type { SectionId } from "../../types";

export interface MovableSectionProps {
  id: SectionId;
  children: ReactNode;
}
