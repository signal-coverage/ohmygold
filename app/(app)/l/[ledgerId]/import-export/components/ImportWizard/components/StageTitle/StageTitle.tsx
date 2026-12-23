"use client";

import { useEffect, useRef } from "react";
import { TITLE } from "./styles";
import type { StageTitleProps } from "./types";

/** Names a step that replaced the one before. It takes the focus, which was on a button that is gone. */
export function StageTitle({ children }: StageTitleProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h3 ref={heading} tabIndex={-1} className={TITLE}>
      {children}
    </h3>
  );
}
