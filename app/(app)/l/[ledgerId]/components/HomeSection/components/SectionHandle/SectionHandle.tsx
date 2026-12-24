"use client";

import { useContext } from "react";
import { GripIcon } from "@/components/icons";
import { SectionHandleContext } from "../../consts";
import { HANDLE, ICON } from "./styles";
import type { SectionHandleProps } from "./types";

/** What a section is dragged by. A plain button: the drag and drop needs its element and its events. */
export function SectionHandle({ title }: SectionHandleProps) {
  const drag = useContext(SectionHandleContext);
  if (drag === null) return null;
  const { attach, props } = drag;
  return (
    <button type="button" {...props} ref={attach} aria-label={`Mover sección ${title}`} className={HANDLE}>
      <GripIcon className={ICON} aria-hidden="true" />
    </button>
  );
}
