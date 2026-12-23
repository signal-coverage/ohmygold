import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  description?: string;
  /** The page's own buttons. */
  actions?: ReactNode;
}
