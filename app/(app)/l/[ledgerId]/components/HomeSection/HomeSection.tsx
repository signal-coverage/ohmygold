"use client";

import { useId } from "react";
import { SECTION, TITLE } from "./styles";
import type { HomeSectionProps } from "./types";

/** The frame of each thing on the home: a card named by its heading. */
export function HomeSection({ title, children, ref }: HomeSectionProps) {
  const titleId = useId();
  return (
    <section ref={ref} aria-labelledby={titleId} className={SECTION}>
      <h2 id={titleId} className={TITLE}>
        {title}
      </h2>
      {children}
    </section>
  );
}
