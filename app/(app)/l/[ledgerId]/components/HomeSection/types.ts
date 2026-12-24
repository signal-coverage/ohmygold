import type { HTMLAttributes, ReactNode, Ref } from "react";

/** What makes a section's handle the thing it is dragged by. */
export interface SectionDrag {
  /** Given the handle's element, so the focus returns to it after a move with the keyboard. */
  attach: (element: HTMLElement | null) => void;
  props: HTMLAttributes<HTMLButtonElement>;
}

export interface HomeSectionProps {
  title: string;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}
