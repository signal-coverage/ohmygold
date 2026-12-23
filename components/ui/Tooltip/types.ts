import type { ReactElement, ReactNode } from "react";

export interface TooltipProps {
  content: ReactNode;
  /** One focusable control, such as our `Button`: a tooltip on plain text is unreachable by keyboard. */
  children: ReactElement;
}
