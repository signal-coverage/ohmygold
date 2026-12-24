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
  /** Narrower tabs, smaller below a wide window: for several that must all stay in sight in a narrow column. */
  isFitted?: boolean;
  /** Leave both out to let the tabs keep their own state. */
  selected?: string;
  onChange?: (id: string) => void;
}
