import type { ReactNode } from "react";

export interface TextLinkProps {
  href: string;
  children: ReactNode;
  /** Says which one it is, where several links read the same. */
  ariaLabel?: string;
}
