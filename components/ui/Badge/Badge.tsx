"use client";

import { Chip } from "@heroui/react";
import { CHIP_COLOR } from "./consts";
import type { BadgeProps } from "./types";

/** A status label. HeroUI calls this a Chip; its own Badge is a counter pinned to an avatar. */
export function Badge({ children, tone = "neutral" }: BadgeProps) {
  return (
    <Chip size="sm" variant="soft" color={CHIP_COLOR[tone]}>
      {children}
    </Chip>
  );
}
