"use client";

import { useId } from "react";
import { SectionHandle } from "./components/SectionHandle";
import { HEADER, SECTION, TITLE } from "./styles";
import type { HomeSectionProps } from "./types";

/** The frame of each thing on the home: a card named by its heading. */
export function HomeSection({ title, children, ref }: HomeSectionProps) {
  const titleId = useId();
  return (
    <section ref={ref} aria-labelledby={titleId} className={SECTION}>
      <div className={HEADER}>
        <h2 id={titleId} className={TITLE}>
          {title}
        </h2>
        <SectionHandle title={title} />
      </div>
      {children}
    </section>
  );
}
