import type { ReactNode, Ref } from "react";

export interface HomeSectionProps {
  title: string;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
}
