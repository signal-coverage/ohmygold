import type { ReactNode } from "react";

export interface TabItem {
  id: string;
  label: string;
  content: ReactNode;
}

export interface TabsProps {
  /** Names the group of tabs. */
  label: string;
  items: readonly TabItem[];
  /** Leave both out to let the tabs keep their own state. */
  selected?: string;
  onChange?: (id: string) => void;
}
